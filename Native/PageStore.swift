import Foundation
import CoreGraphics

/// User-authored presentation files have their own directory, schema, backup and
/// save path. The gallery has no API for writing a dataset or the intake ledger.
final class PageStore {
    typealias Row = [String: Any]
    typealias Sources = [String: Storage.PageSource]
    typealias Catalog = [String: Sources]
    private let folder: URL
    private let fs = FileManager.default
    private let invalid = DashboardError("页面格式或引用有误。布局只允许展示设置和本项目的数据引用。")
    private let pathsError = DashboardError("无法安全打开页面目录。请检查「通政司/页面」的文件类型和访问权限。")
    private let maxBytes = 8 * 1024 * 1024

    init(directory: URL) {
        folder = directory.appendingPathComponent("页面", isDirectory: true)
    }

    private func isReal(_ url: URL, type: FileAttributeType) throws -> Bool {
        do {
            let info = try fs.attributesOfItem(atPath: url.path)
            guard info[.type] as? FileAttributeType == type else { throw pathsError }
            return true
        } catch let err as NSError where err.domain == NSCocoaErrorDomain && err.code == NSFileReadNoSuchFileError {
            return false
        }
    }
    private func path(_ project: String, backup: Bool = false) throws -> URL {
        guard let id = UUID(uuidString: project) else { throw invalid }
        return folder.appendingPathComponent(id.uuidString.lowercased() + (backup ? ".previous.json" : ".json"))
    }
    private func matches(_ r: Row, _ names: String) -> Bool {
        Set(r.keys) == Set(names.split(separator: " ").map(String.init))
    }
    private func integer(_ v: Any?, _ range: ClosedRange<Int>) -> Int? {
        guard let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
              let i = v as? Int, range.contains(i) else { return nil }
        return i
    }
    private func boolean(_ v: Any?) -> Bool {
        guard let n = v as? NSNumber else { return false }
        return CFGetTypeID(n) == CFBooleanGetTypeID()
    }
    private func validText(_ v: Any?, _ max: Int) -> Bool {
        guard let text = v as? String, text.utf16.count <= max else { return false }
        return !text.unicodeScalars.contains { $0.value < 32 && ![9,10,13].contains($0.value) }
    }
    private func oneOf(_ v: Any?, _ valid: String) -> Bool {
        guard let t = v as? String else { return false }
        return valid.split(separator: " ").contains(Substring(t))
    }
    private static let charts = """
    line smooth bar step scatter area aurora comet stream ridgeline mixed stack radar race gauge polar bubble parallel donut rose funnel treemap sunburst pack heat radial calendar box histogram sankey chord network density globe ribbon3d bars3d stars3d
    """
    private static let sizes = ["banner": (3,3), "note": (2,3), "rule": (2,2), "clock": (2,4),
                                "metric": (2,4), "chart": (3,9), "table": (3,7), "report": (3,7),
                                "stat": (2,4), "rank": (3,7), "profile": (3,7), "breakdown": (3,7),
                                "comparison": (4,7), "xy": (3,9)]

    // X and Y can reference different tables, but only in this project.
    // Index -1 is the source's original first column. No paired values are stored.
    private func checkXY(_ q: Row, sources: Sources) throws {
        guard oneOf(q["mode"],"scatter path density"), integer(q["range"],0...100000) != nil,
              let axes = q["axes"] as? [Row], axes.count == 2 else { throw invalid }
        var seen = Set<String>()
        for axis in axes {
            guard matches(axis,"dataId index"),
                  let data = axis["dataId"] as? String, let source = sources[data], source.columns > 0,
                  let index = integer(axis["index"], -1...(source.columns - 1)),
                  seen.insert(data + "/" + String(index)).inserted else { throw invalid }
        }
    }

    private let comparisonKeys = "refs format columns details samples baseline window fit"
    private func checkComparison(_ q: Row, sources: Sources) throws {
        guard oneOf(q["format"],"cards compact rows"), integer(q["columns"],0...6) != nil,
              boolean(q["details"]), boolean(q["samples"]), boolean(q["fit"]),
              oneOf(q["baseline"],"day mean"), integer(q["window"],1...100000) != nil else { throw invalid }
        if q["refs"] is NSNull { return }
        guard let refs = q["refs"] as? [Row], !refs.isEmpty else { throw invalid }
        var seen = Set<String>()
        for ref in refs {
            guard matches(ref,"dataId panel group indices"),
                  let data = ref["dataId"] as? String, let source = sources[data], source.columns > 0,
                  let i = integer(ref["panel"],-1...19),
                  let j = integer(ref["group"],0...max(5,(source.columns-1)/Storage.maxSeries)),
                  seen.insert(data + "/" + String(i) + "/" + String(j)).inserted,
                  let list = ref["indices"] as? [Any], (1...Storage.maxSeries).contains(list.count)
            else { throw invalid }
            let columns = Set(list.compactMap { integer($0,0...(source.columns-1)) })
            guard columns.count == list.count else { throw invalid }
            if i == -1 {
                // A normal table's groups are fixed blocks of 20 columns.
                // Replacing a snapshot may temporarily remove its date axis.
                guard source.panels.isEmpty, columns.allSatisfy({ $0 / Storage.maxSeries == j })
                else { throw invalid }
            } else {
                guard source.panels.indices.contains(i), source.panels[i] == "trend",
                      source.groups.indices.contains(i), j < 6, source.groups[i].indices.contains(j),
                      columns.isSubset(of:source.groups[i][j]) else { throw invalid }
            }
        }
    }
    private func checkItem(_ q: Row, sources: Sources) throws -> CGRect {
        guard let k = q["kind"] as? String, let minSize = Self.sizes[k],
              let x = integer(q["x"],0...11), let y = integer(q["y"],0...1799),
              let w = integer(q["w"], minSize.0...12), let h = integer(q["h"], minSize.1...64),
              x + w <= 12, y + h <= 1800, boolean(q["lock"]), boolean(q["mute"]),
              validText(q["title"],120), integer(q["size"],11...54) != nil,
              integer(q["color"],0...8) != nil, oneOf(q["align"],"left center right"),
              oneOf(q["frame"],"plain fine tint top bare"),
              oneOf(q["icon"],"auto none line bar wave bolt chip temp drop wind sun gauge leaf book calendar table data dashboard")
        else { throw invalid }
        var keys = "id kind x y w h lock mute title icon frame align size color"
        if k == "xy" {
            keys += " axes mode range"
            try checkXY(q, sources:sources)
        }
        if k == "comparison" {
            keys += " " + comparisonKeys
            try checkComparison(q, sources:sources)
        }
        if k == "banner" || k == "note" {
            keys += " text"
            guard validText(q["text"], 1200) else { throw invalid }
        }
        if ["metric","chart","table","report","stat","rank","profile","breakdown"].contains(k) {
            keys += " dataId range"
            guard let dataset = q["dataId"] as? String, let source = sources[dataset],
                  integer(q["range"],0...100000) != nil else { throw invalid }
            if k == "report" {
                keys += " panel table"
                guard let i = integer(q["panel"],0...19), source.panels.indices.contains(i),
                      ["matrix","bars"].contains(source.panels[i]), boolean(q["table"]) else { throw invalid }
            } else {
                keys += " indices"
                guard let list = q["indices"] as? [Any], (1...Storage.maxSeries).contains(list.count),
                      source.columns > 0, !["metric","stat"].contains(k) || list.count == 1,
                      Set(list.compactMap { integer($0, 0...(source.columns-1)) }).count == list.count
                else { throw invalid }
            }
            if ["stat","rank","profile","breakdown"].contains(k) {
                guard integer(q["range"],0...0) != nil else { throw invalid }
            }
            if k == "stat" || k == "breakdown" {
                keys += " method"
                guard oneOf(q["method"],"mean min max count coverage") else { throw invalid }
            }
            if k == "rank" {
                keys += " order"
                guard oneOf(q["order"],"high low source") else { throw invalid }
            }
            if k == "chart" {
                keys += " type paint legend glow labels motion"
                guard oneOf(q["type"], Self.charts), oneOf(q["paint"],"court cyan azure bright neon"),
                      boolean(q["legend"]), boolean(q["glow"]), boolean(q["motion"]), boolean(q["labels"])
                else { throw invalid }
            }
        }
        guard matches(q,keys) else { throw invalid }
        return CGRect(x:x, y:y, width:w, height:h)
    }

    private func checkBook(_ value: Any?, sources: Sources) throws {
        if value is NSNull { return }
        guard let book = value as? Row, matches(book,"active pages"), let active = book["active"] as? String,
              let pages = book["pages"] as? [Row], (1...20).contains(pages.count) else { throw invalid }
        var ids = Set<String>()
        for p in pages {
            let managed = p["managed"] != nil
            guard matches(p,"id name skin font gap radius step texture colors items" + (managed ? " managed" : "")),
                  !managed || (boolean(p["managed"]) && p["managed"] as? Bool == true),
                  let pageID = p["id"] as? String, UUID(uuidString:pageID) != nil, ids.insert(pageID).inserted,
                  validText(p["name"],48), oneOf(p["skin"],"court jade dusk indigo amber"),
                  oneOf(p["font"],"song hei"), oneOf(p["texture"],"plain mountains dots silk"),
                  integer(p["gap"],4...24) != nil, integer(p["radius"],0...32) != nil,
                  integer(p["step"],22...36) != nil, let colors = p["colors"] as? [String:String],
                  let items = p["items"] as? [Row], items.count <= 64 else { throw invalid }
            for (key, hex) in colors {
                guard oneOf(key,"paper card ink muted accent grid") || (1...Storage.maxSeries).contains(where: { key == "color-\($0)" }),
                      hex.utf8.count == 7, hex.range(of:"^#[a-fA-F0-9]{6}$",options:.regularExpression) != nil
                else { throw invalid }
            }
            var rects: [CGRect] = []
            var itemIDs = Set<String>()
            for item in items {
                guard let id = item["id"] as? String, UUID(uuidString:id) != nil,
                      managed || item["kind"] as? String != "comparison",
                      itemIDs.insert(id).inserted else { throw invalid }
                let rect = try checkItem(item, sources:sources)
                guard !rects.contains(where: { $0.minX < rect.maxX && rect.minX < $0.maxX && $0.minY < rect.maxY && rect.minY < $0.maxY }) else { throw invalid }
                rects.append(rect)
            }
        }
        guard ids.contains(active) else { throw invalid }
    }
    private func verify(_ bytes: Data, project: String, catalog: Catalog) throws -> String {
        guard bytes.count <= maxBytes, let sources = catalog[project],
              let value = try JSONSerialization.jsonObject(with:bytes) as? Row,
              matches(value,"version projectId published draft home" + (value["smart"] == nil ? "" : " smart") +
                (value["boardComparison"] == nil ? "" : " boardComparison")),
              integer(value["version"],1...1) == 1, value["projectId"] as? String == project,
              boolean(value["home"]), let text = String(data:bytes,encoding:.utf8) else { throw invalid }
        try checkBook(value["published"],sources:sources)
        try checkBook(value["draft"],sources:sources)
        if let board = value["boardComparison"] {
            guard let options = board as? Row, matches(options,"mute " + comparisonKeys),
                  boolean(options["mute"]) else { throw invalid }
            try checkComparison(options,sources:sources)
        }
        if let preference = value["smart"], !(preference is NSNull) {
            guard let option = preference as? Row, matches(option,"dataId skin kind indices"),
                  let data = option["dataId"] as? String, let source = sources[data], source.columns > 0,
                  oneOf(option["skin"],"court jade dusk indigo amber"),
                  oneOf(option["kind"],"overview measure detail geo report focus"),
                  let list = option["indices"] as? [Any], (1...Storage.maxSeries).contains(list.count),
                  option["kind"] as? String != "focus" || list.count == 1,
                  Set(list.compactMap { integer($0, 0...(source.columns-1)) }).count == list.count
            else { throw invalid }
        }
        return text
    }
    private func read(_ url: URL, project: String, catalog: Catalog) throws -> String? {
        guard try isReal(url, type:.typeRegular) else { return nil }
        let attributes = try fs.attributesOfItem(atPath:url.path)
        guard let size = attributes[.size] as? NSNumber, size.intValue <= maxBytes else { throw invalid }
        return try verify(Data(contentsOf:url), project:project, catalog:catalog)
    }
    func load(catalog: Catalog) throws -> [String:Row] {
        guard try isReal(folder, type:.typeDirectory) else { return [:] }
        var result: [String:Row] = [:]
        for id in catalog.keys {
            do {
                if let text = try read(path(id),project:id,catalog:catalog) {
                    result[id] = ["text":text]
                    continue
                }
                if let text = try read(path(id,backup:true),project:id,catalog:catalog) {
                    result[id] = ["text":text,"recovered":true]
                }
            } catch {
                if let text = try? read(path(id,backup:true),project:id,catalog:catalog) {
                    result[id] = ["text":text,"recovered":true]
                } else {
                    result[id] = ["error":"自定义页面无法读取。已保留页面文件和原始数据。"]
                }
            }
        }
        return result
    }
    func save(project: String, text: String, catalog: Catalog) throws {
        let data = Data(text.utf8)
        _ = try verify(data,project:project,catalog:catalog)
        let file = try path(project), prior = try path(project,backup:true)
        if try !isReal(folder,type:.typeDirectory) {
            try fs.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        }
        let hasMain = try isReal(file,type:.typeRegular)
        let hasPrevious = try isReal(prior,type:.typeRegular)
        if hasMain, let old = try? read(file,project:project,catalog:catalog) {
            if old == text { return }
            try Data(old.utf8).write(to:prior,options:.atomic)
        } else if hasPrevious || hasMain {
            // Never replace a damaged primary unless a usable recovery copy exists.
            guard let _ = try read(prior,project:project,catalog:catalog) else { throw invalid }
        }
        try data.write(to:file,options:.atomic)
    }
}
