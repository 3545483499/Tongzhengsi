import Foundation

struct DashboardError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

/// Access only from the bridge's serial file queue. No path comes from the page.
final class Storage {
    // Keep in sync with Web/series.js. This limits a view, never a source table.
    static let maxSeries = 20
    private typealias Record = [String: Any]
    private let directory: URL
    private var primary: URL { directory.appendingPathComponent("dashboard.json") }
    private var backup: URL { directory.appendingPathComponent("dashboard.previous.json") }
    private enum Source { case unavailable, empty, primary, backup }
    private var source = Source.unavailable
    private let locked = DashboardError("原始数据只读。请通过自动导入接口更新数据。")
    private let mismatch = DashboardError("导入结果与收件箱中的原始请求不一致，未写入。")

    init(directory: URL) { self.directory = directory }

    // Only identifiers and structural metadata cross into the page store.
    struct PageSource {
        let columns: Int
        let panels: [String]
        // Producer snapshots may switch off comparison metadata, but never
        // reassign a trend group's columns. Keep those references restorable.
        let groups: [[Set<Int>]]
    }
    private(set) var pageCatalog: [String: [String: PageSource]] = [:]
    private func rememberSources(_ root: Record) {
        var index: [String: [String: PageSource]] = [:]
        for project in root["projects"] as? [Record] ?? [] {
            guard let id = project["id"] as? String else { continue }
            index[id] = [:]
            for data in project["datasets"] as? [Record] ?? [] {
                guard let key = data["id"] as? String else { continue }
                let count = (data["series"] as? [Any])?.count ?? 0
                let panels = (data["report"] as? Record)?["panels"] as? [Record] ?? []
                let groups = panels.map { panel in
                    (panel["groups"] as? [Record] ?? []).map { Set($0["indices"] as? [Int] ?? []) }
                }
                index[id]?[key] = PageSource(columns: count, panels: panels.map { $0["kind"] as? String ?? "" }, groups: groups)
            }
        }
        pageCatalog = index
    }

    /// A malformed file can be restored from the previous revision. A valid
    /// but unsupported file must never be replaced by a stale revision.
    private func workspace(_ data: Data) throws -> Record? {
        guard data.count <= 256 * 1024 * 1024 else {
            throw DashboardError("工作区超过 256 MiB，无法写入。")
        }
        guard let root = try? JSONSerialization.jsonObject(with: data) as? Record,
              let version = root["version"] as? Int else { return nil }
        guard version == 1 else {
            throw DashboardError("工作区版本与当前应用不兼容。")
        }
        guard let active = root["active"] as? String,
              let projects = root["projects"] as? [Record],
              projects.contains(where: { $0["id"] as? String == active }) else { return nil }
        return root
    }

    func load() throws -> (text: String?, recovered: Bool) {
        source = .unavailable
        pageCatalog = [:]
        let manager = FileManager.default
        if !manager.fileExists(atPath: primary.path) && !manager.fileExists(atPath: backup.path) {
            source = .empty
            return (nil, false)
        }
        for url in [primary, backup] where manager.fileExists(atPath: url.path) {
            let data = try Data(contentsOf: url, options: .mappedIfSafe)
            if let current = try workspace(data), let text = String(data: data, encoding: .utf8) {
                rememberSources(current)
                source = url == primary ? .primary : .backup
                return (text, source == .backup)
            }
        }
        throw DashboardError("无法读取工作区或备份。原文件已保留在 \(directory.path)。")
    }

    func seed(_ text: String) throws {
        guard source == .empty, !FileManager.default.fileExists(atPath: primary.path),
              !FileManager.default.fileExists(atPath: backup.path) else { throw locked }
        let data = Data(text.utf8)
        guard let initial = try workspace(data), initial["receipts"] == nil else { throw locked }
        try persist(data, previous: nil)
        rememberSources(initial)
    }

    // Compare canonical JSON instead of NSDictionary equality, which equates
    // booleans with 0 and 1. Never re-encode the dashboard on disk.
    private func same(_ a: Any, _ b: Any) throws -> Bool {
        try JSONSerialization.data(withJSONObject: a, options: [.sortedKeys]) ==
            JSONSerialization.data(withJSONObject: b, options: [.sortedKeys])
    }

    private func protectedFields(_ root: Record) -> Record {
        var output = root.filter { !["active", "collapsed"].contains($0.key) }
        let projects = root["projects"] as! [Record] // checked in workspace()
        output["projects"] = projects.map { project in
            project.filter { ["id", "name", "demo", "datasets"].contains($0.key) }
        }
        return output
    }

    /// Routine edits may change presentation but must preserve all raw data,
    /// project identities and the entire deduplication ledger.
    func save(_ text: String) throws {
        try update(text) { before, after in
            guard try same(protectedFields(before), protectedFields(after)) else { throw locked }
        }
    }

    /// The bridge passes the native claim's bytes (decoded to UTF-8) and digest,
    /// not a source chosen by the WebView. Only that one batch may be written.
    func importBatch(_ text: String, digest: String, sourceText: String) throws {
        let source = Data(sourceText.utf8)
        guard let request = try JSONSerialization.jsonObject(with: source) as? Record,
              let version = request["version"] as? Int, [1, 2].contains(version),
              let key = request["requestId"] as? String, !key.isEmpty,
              let name = request["dataset"] as? String,
              let mode = request["mode"] as? String,
              version == 2 ? mode == "snapshot" : ["append", "create", "replace"].contains(mode),
              let columns = request["columns"] as? [String], (2...256).contains(columns.count),
              let rows = request["rows"] as? [[Any]], !rows.isEmpty, rows.allSatisfy({ $0.count == columns.count })
        else { throw mismatch }
        let extendGroups = request["extendGroups"] != nil
        if extendGroups {
            guard version == 2, let flag = request["extendGroups"] as? NSNumber,
                  CFGetTypeID(flag) == CFBooleanGetTypeID(), flag.boolValue else { throw mismatch }
        }
        try update(text) { before, after in
            let previous = before["receipts"] as? Record ?? [:]
            guard previous[key] == nil, var ledger = after["receipts"] as? Record,
                  let entry = ledger.removeValue(forKey: key) as? Record,
                  let result = entry["result"] as? Record, let id = result["projectId"] as? String,
                  let title = result["project"] as? String, try same(previous, ledger)
            else { throw mismatch }

            var oldProjects = before["projects"] as! [Record]
            var projects = after["projects"] as! [Record]
            guard let index = projects.firstIndex(where: { $0["id"] as? String == id }) else { throw mismatch }
            let project = projects.remove(at: index)
            let oldIndex = oldProjects.firstIndex { $0["id"] as? String == id }
            let prior = oldIndex.map { oldProjects.remove(at: $0) }
            let requestedID = request["projectId"] as? String
            let requestedName = request["project"] as? String
            guard (requestedID == nil) != (requestedName == nil),
                  requestedID != nil ? requestedID?.lowercased() == id.lowercased() : requestedName == title,
                  project["name"] as? String == title,
                  try same(oldProjects, projects) else { throw mismatch }
            if let prior {
                let meta = { (p: Record) in p.filter { !["cards", "datasets"].contains($0.key) } }
                guard oldIndex == index, try same(meta(prior), meta(project)) else { throw mismatch }
            } else {
                guard requestedName != nil, request["createProject"] as? Bool == true,
                      !oldProjects.contains(where: { $0["name"] as? String == title }) else { throw mismatch }
            }

            var other = prior?["datasets"] as? [Record] ?? []
            guard var datasets = project["datasets"] as? [Record],
                  let targetIndex = datasets.firstIndex(where: { $0["name"] as? String == name })
            else { throw mismatch }
            let target = datasets.remove(at: targetIndex)
            let old = other.firstIndex { $0["name"] as? String == name }.map { other.remove(at: $0) }
            guard try same(other, datasets), let dataID = target["id"] as? String,
                  !other.contains(where: { $0["id"] as? String == dataID }),
                  old == nil ? mode != "replace" : mode != "create" && old?["id"] as? String == dataID
            else { throw mismatch }
            // A report is raw data. Never accept a replacement supplied by the
            // presentation editor or a partial v1 append to an annotated series.
            if version == 2 {
                guard let incoming = request["report"] as? Record,
                      let stored = target["report"] as? Record,
                      old == nil || old?["report"] is Record,
                      try same(incoming, stored) else { throw mismatch }
                try validateTrendColumns(incoming, count: columns.count - 1)
                if let old {
                    try validateBindings(old, incoming, newCount: columns.count - 1, extend: extendGroups)
                }
            } else {
                guard request["report"] == nil, target["report"] == nil, old?["report"] == nil
                else { throw mismatch }
            }
            let count = try validateValues(target, prior: old, append: mode == "append",
                                           extend: extendGroups, columns: columns, rows: rows)
            let expected: Record = ["status": "imported", "requestId": key, "projectId": id, "project": title,
                                    "dataset": name, "mode": mode, "rows": rows.count, "totalRows": count]
            let receipt: Record = ["digest": digest, "result": expected]
            guard try same(receipt, entry) else { throw mismatch }
        }
    }

    // Validate the first snapshot here too, including distinct in-range columns.
    private func validateTrendColumns(_ report: Record, count: Int) throws {
        guard let panels = report["panels"] as? [Record] else { throw mismatch }
        for panel in panels where panel["kind"] as? String == "trend" {
            guard let groups = panel["groups"] as? [Record], (1...6).contains(groups.count) else { throw mismatch }
            for group in groups {
                guard let ids = group["indices"] as? [NSNumber],
                      (1...Self.maxSeries).contains(ids.count) else { throw mismatch }
                var seen = Set<Int>()
                for id in ids {
                    guard CFGetTypeID(id) != CFBooleanGetTypeID(), let i = id as? Int,
                          (0..<count).contains(i), seen.insert(i).inserted else { throw mismatch }
                }
            }
        }
    }

    // Independently check old bindings and the exact suffix of an opt-in snapshot.
    private func validateBindings(_ old: Record, _ incoming: Record, newCount: Int, extend: Bool) throws {
        guard let oldCount = (old["series"] as? [Record])?.count,
              oldCount == newCount || (extend && oldCount < newCount),
              let report = old["report"] as? Record, let panels = report["panels"] as? [Record],
              let next = incoming["panels"] as? [Record], next.count == panels.count else { throw mismatch }
        var suffix: [Any] = []
        for (before, after) in zip(panels, next) {
            guard let kind = before["kind"] as? String, after["kind"] as? String == kind else { throw mismatch }
            if kind != "trend" { continue }
            guard let groups = before["groups"] as? [Record], let updated = after["groups"] as? [Record],
                  (1...6).contains(updated.count), groups.count <= updated.count else { throw mismatch }
            for (i, group) in updated.enumerated() {
                guard let indices = group["indices"] as? [Any] else { throw mismatch }
                if i < groups.count {
                    guard let prior = groups[i]["indices"] as? [Any], try same(prior, indices) else { throw mismatch }
                } else {
                    suffix.append(contentsOf: indices)
                }
            }
        }
        guard try same(suffix, Array(oldCount..<newCount)) else { throw mismatch }
    }

    // Mirror the unit syntax used by Web/import.js, including Chinese brackets.
    private static let unit = try! NSRegularExpression(pattern: #"(?:\(([^()]+)\)|（([^（）]+)）|\[([^\[\]]+)\]|【([^【】]+)】)$"#)
    private func field(_ label: String) -> (String, String) {
        let text = label as NSString
        guard let match = Self.unit.firstMatch(in: label, range: NSRange(location: 0, length: text.length)),
              match.range.location > 0 else { return (label, "") }
        let trim = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{FEFF}"))
        let value = text.substring(with: match.range) as NSString
        return (text.substring(to: match.range.location).trimmingCharacters(in: trim),
                value.substring(with: NSRange(location: 1, length: value.length - 2)).trimmingCharacters(in: trim))
    }

    // JSONSerialization may choose NSDecimalNumber for a long fixed-point
    // representation of a scientific-notation source. Its doubleValue can round
    // twice. Parse its exact decimal string directly into WebKit's IEEE double.
    private func reading(_ number: NSNumber) -> Double {
        if let decimal = number as? NSDecimalNumber, let value = Double(decimal.stringValue) {
            return value
        }
        return number.doubleValue
    }

    private func validateValues(_ data: Record, prior: Record?, append: Bool, extend: Bool,
                                columns: [String], rows: [[Any]]) throws -> Int {
        let existing = prior?["series"] as? [Record] ?? []
        let oldX = prior?["x"] as? [Any] ?? []
        let offset = append ? oldX.count : 0
        let total = offset + rows.count
        guard let x = data["x"] as? [Any], let series = data["series"] as? [Record],
              x.count == total, total <= 100_000, total * columns.count <= 1_000_000,
              data["xLabel"] as? String == columns[0], series.count + 1 == columns.count,
              prior == nil || (prior?["xLabel"] as? String == columns[0] &&
                               (existing.count == series.count || (extend && existing.count < series.count)))
        else { throw mismatch }
        for j in columns.indices {
            let actual: [Any], original: [Any]
            if j == 0 {
                actual = x
                original = oldX
            } else {
                let s = series[j - 1], (label, unit) = field(columns[j])
                guard let values = s["values"] as? [Any], values.count == total,
                      s["name"] as? String == label, s["unit"] as? String == unit else { throw mismatch }
                actual = values
                if j <= existing.count {
                    let old = existing[j - 1]
                    guard old["name"] as? String == label, old["unit"] as? String == unit,
                          let values = old["values"] as? [Any] else { throw mismatch }
                    original = values
                } else { original = [] }
            }
            if offset > 0, try !same(original, Array(actual.prefix(offset))) { throw mismatch }
            for i in rows.indices {
                let input = rows[i][j], output = actual[offset + i]
                switch (input, output) {
                case let (a as NSNumber, b as NSNumber):
                    guard CFGetTypeID(a) != CFBooleanGetTypeID(), CFGetTypeID(b) != CFBooleanGetTypeID(),
                          reading(a) == reading(b) else { throw mismatch }
                case let (a as String, b as String) where j == 0 && a.utf8.elementsEqual(b.utf8): break
                case (is NSNull, is NSNull) where j > 0: break
                default: throw mismatch
                }
            }
        }
        return total
    }

    private func update(_ text: String, validate: (Record, Record) throws -> Void) throws {
        guard source == .primary || source == .backup else { throw locked }
        let data = Data(text.utf8)
        let previous = try Data(contentsOf: source == .primary ? primary : backup, options: .mappedIfSafe)
        guard let prior = try workspace(previous), let next = try workspace(data) else {
            throw DashboardError("工作区数据格式不完整。")
        }
        try validate(prior, next)
        try persist(data, previous: previous)
        rememberSources(next)
    }

    private func persist(_ data: Data, previous: Data?) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        // After recovery, never rotate a corrupt primary over the known good copy.
        if source == .primary { try previous?.write(to: backup, options: .atomic) }
        try data.write(to: primary, options: .atomic)
        source = .primary
    }
}
