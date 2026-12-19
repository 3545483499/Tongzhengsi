// swiftc Native/Storage.swift Tests/ReadOnlyTests.swift -o /path/to/temporary-test
import Foundation

@main
struct ReadOnlyTests {
    static func main() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let db = Storage(directory: folder)
        let primary = folder.appendingPathComponent("dashboard.json")
        let backup = folder.appendingPathComponent("dashboard.previous.json")
        func check(_ condition: Bool) { precondition(condition) }
        func fails(_ message: String, _ operation: () throws -> Void) {
            let before = try? Data(contentsOf: primary), copy = try? Data(contentsOf: backup)
            do { try operation(); preconditionFailure(message) } catch {}
            check(before == (try? Data(contentsOf: primary)) && copy == (try? Data(contentsOf: backup)))
        }

        let first = #"{"id":"x","name":"波形","xLabel":"序号","x":["001",2],"series":[{"name":"电压","unit":"V","values":[1,9007199254740993]}]}"#
        let second = #"{"id":"y","name":"参考","xLabel":"序号","x":[1],"series":[{"name":"温度","unit":"℃","values":[14]}]}"#
        func workspace(_ data: String, _ receipt: String = "") -> String {
            let ledger = receipt.isEmpty ? "" : ",\"receipts\":{\(receipt)}"
            return """
            {"version":1,"active":"p","projects":[{"id":"p","name":"测试","demo":false,"datasets":[\(data),\(second)],"cards":[],"theme":"ming"},
             {"id":"q","name":"其他","demo":true,"datasets":[\(second)],"cards":[]}]\(ledger),"collapsed":false}
            """
        }
        let initial = workspace(first)
        fails("seed before load") { try db.seed(initial) }
        check(try db.load().text == nil)
        fails("empty workspace save") { try db.save(initial) }
        try db.seed(initial)
        fails("second seed") { try db.seed(initial) }
        check(try db.load().text == initial)
        for (from,to) in [("9007199254740993","9007199254740992"), ("[1,900", "[true,900"),
                          ("001","002"), ("电压","电流"), ("测试","演示"), ("\(first),",""),
                          ("\(first),","\(first),\(first),"), ("参考","伪造"), ("false","true")] {
            fails("manual raw write") { try db.save(initial.replacingOccurrences(of: from, with: to)) }
        }
        let presentation = initial.replacingOccurrences(of: "ming", with: "night")
            .replacingOccurrences(of: #""active":"p""#, with: #""active":"q""#)
            .replacingOccurrences(of: #""cards":[]"#, with: ##""cards":[{"icon":"sun"}],"color":"#abcdef""##)
        try db.save(presentation)
        check(try String(contentsOf: backup, encoding: .utf8) == initial)
        try db.save(initial)

        let request = #"{"version":1,"requestId":"r","project":"测试","dataset":"波形","mode":"append","columns":["序号","电压（V）"],"rows":[["003",1.766848673245784e-06],[4,null]]}"#
        let receipt = #""r":{"digest":"authorized","result":{"status":"imported","requestId":"r","projectId":"p","project":"测试","dataset":"波形","mode":"append","rows":2,"totalRows":4}}"#
        let appended = first.replacingOccurrences(of: #"["001",2]"#, with: #"["001",2,"003",4]"#)
            .replacingOccurrences(of: "0993]", with: "0993,0.000001766848673245784,null]")
        let changed = workspace(appended, receipt)
        func apply(_ proposal: String) throws {
            try db.importBatch(proposal, digest: "authorized", sourceText: request)
        }
        fails("change through presentation API") { try db.save(changed) }
        for (from,to) in [("authorized","unknown"), ("[1,900","[2,900"), ("3245784","3245785"), ("参考","篡改"),
                          ("null","5"), ("003","zero"), ("totalRows\":4","totalRows\":3")] {
            fails("payload mismatch") { try apply(changed.replacingOccurrences(of: from, with: to)) }
        }
        try apply(changed)
        fails("replay") { try apply(changed) }
        fails("receipt removal") { try db.save(workspace(appended)) }
        try db.save(changed.replacingOccurrences(of: "ming", with: "night"))
        try Data("corrupt".utf8).write(to: primary, options: .atomic)
        let restored = try db.load()
        check(restored.recovered && restored.text == changed)
        try db.save(changed)
        check(try String(contentsOf: backup, encoding: .utf8) == changed)
        // A v2 source may explicitly append a trend group. Even a matching
        // WebView proposal must keep the old names, units and index bindings.
        let reports = Storage(directory: folder.appendingPathComponent("reports"))
        check(try reports.load().text == nil)
        let group = #"{"title":"趋势","indices":[0],"cells":[[{"note":"n"}]]}"#
        let extra = #"{"title":"比例","indices":[1],"showNotes":true,"cells":[[{"note":"1/2"}]]}"#
        func report(_ groups: String) -> String {
            #"{"panels":[{"kind":"trend","width":2,"title":"图","caption":"","groups":[\#(groups)]}]}"#
        }
        let base = #"{"name":"电压","unit":"V","values":[7]}"#
        let more = #"{"name":"比例","unit":"%","values":[50]}"#
        func data(_ values: String, _ r: String) -> String {
            #"{"id":"z","name":"记录","xLabel":"序号","x":[1],"series":[\#(values)],"report":\#(r)}"#
        }
        let original = workspace(data(base, report(group)))
        try reports.seed(original)
        let received = #""b":{"digest":"ok","result":{"status":"imported","requestId":"b","projectId":"p","project":"测试","dataset":"记录","mode":"snapshot","rows":1,"totalRows":1}}"#
        func send(_ flag: String, _ groups: String, rename: Bool = false) throws {
            let r = report(groups)
            let source = #"{"version":2,\#(flag)"requestId":"b","project":"测试","dataset":"记录","mode":"snapshot","columns":["序号","电压 (V)","比例 (%)"],"rows":[[1,7,50]],"report":\#(r)}"#
            let updated = workspace(data(base + "," + more, r), received)
            func label(_ value: String) -> String {
                rename ? value.replacingOccurrences(of: "电压", with: "改名") : value
            }
            try reports.importBatch(label(updated), digest: "ok", sourceText: label(source))
        }
        let opt = #""extendGroups":true,"#, both = group + "," + extra
        for bad in ["", #""extendGroups":1,"#, #""extendGroups":false,"#] {
            fails("invalid opt-in") { try send(bad, both) }
        }
        for bad in [group, extra + "," + group, group + "," + group,
                    both.replacingOccurrences(of: "[1]", with: "[true]")] {
            fails("invalid extension") { try send(opt, bad) }
        }
        fails("old name changed") { try send(opt, both, rename: true) }
        check(try reports.load().text == original)
        try send(opt, both)
        check(try reports.load().text == workspace(data(base + "," + more, report(both)), received))
        // Exercise the native extension boundary independently from the WebView.
        let wide = Storage(directory: folder.appendingPathComponent("wide"))
        check(try wide.load().text == nil)
        try wide.seed(original)
        func extend(_ n: Int) throws {
            let series = (1...n).map { #"{"name":"点\#($0)","unit":"V","values":[\#($0)]}"# }.joined(separator:",")
            let columns = (1...n).map { #""点\#($0) (V)""# }.joined(separator:",")
            let ids = (1...n).map(String.init).joined(separator:",")
            let notes = Array(repeating:#"{"note":"实测"}"#,count:n).joined(separator:",")
            let add = #"{"title":"新增","indices":[\#(ids)],"cells":[[\#(notes)]]}"#
            let r = report(group + "," + add)
            let source = #"{"version":2,"extendGroups":true,"requestId":"b","project":"测试","dataset":"记录","mode":"snapshot","columns":["序号","电压 (V)",\#(columns)],"rows":[[1,7,\#(ids)]],"report":\#(r)}"#
            try wide.importBatch(workspace(data(base + "," + series, r), received), digest:"ok", sourceText:source)
        }
        fails("21 series in one group") { try extend(21) }
        check(try wide.load().text == original)
        try extend(20)
        check(wide.pageCatalog["p"]?["z"]?.columns == 21)
        print("Read-only storage tests passed")
    }
}
