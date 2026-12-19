// swiftc Native/Inbox.swift Tests/InboxTests.swift -o /path/to/temporary-test
import Foundation
import CryptoKit

@main
struct InboxTests {
    static func main() throws {
        let fm = FileManager.default
        let folder = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? fm.removeItem(at: folder) }
        var queue = Inbox(directory: folder)
        func check(_ passed: Bool, _ label: String) {
            precondition(passed, label)
        }
        func fails(_ label: String, _ action: () throws -> Void) {
            do { try action(); preconditionFailure(label) } catch {}
        }
        let inbox = queue.root.appendingPathComponent("收件箱")
        let out = queue.root.appendingPathComponent("回执")
        let work = queue.root.appendingPathComponent("处理中")
        let back = queue.root.appendingPathComponent("退回")
        func put(_ name: String, _ data: Data) throws {
            try data.write(to: inbox.appendingPathComponent(name), options: .atomic)
        }
        func result(_ name: String) throws -> [String: Any] {
            let bytes = try Data(contentsOf: out.appendingPathComponent(name + ".result.json"))
            return try JSONSerialization.jsonObject(with: bytes) as! [String: Any]
        }

        check(try queue.next() == nil, "new workspace")
        let bytes = Data("\u{feff}{\"样本\":42}".utf8)
        try put(".unfinished.json", bytes)
        try put("ignored.tmp", bytes)
        try fm.createDirectory(at: inbox.appendingPathComponent("directory.json"), withIntermediateDirectories: false)
        try fm.createSymbolicLink(at: inbox.appendingPathComponent("link.json"),
                                  withDestinationURL: inbox.appendingPathComponent("ignored.tmp"))
        check(try queue.next() == nil, "ignore hidden, symlink, non-json and directories")
        try put("a.json", Data([0xff, 0x99]))
        try put("b.JSON", bytes)
        try fm.setAttributes([.modificationDate: Date(timeIntervalSince1970: 5)], ofItemAtPath: inbox.appendingPathComponent("b.JSON").path)
        let entry = try queue.next()!
        check(entry["name"] as? String == "b.JSON" && entry["text"] as? String == "{\"样本\":42}", "order and BOM")
        let sha = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
        check(entry["digest"] as? String == sha, "digest on original bytes")
        check(fm.fileExists(atPath: work.appendingPathComponent("b.JSON").path), "atomic claim")
        fails("cannot acknowledge another file") {
            _ = try queue.finish(["name":"../a.json", "status":"imported"])
        }
        fails("digest mismatch") {
            _ = try queue.finish(["name":"b.JSON", "status":"imported", "digest":"bad"])
        }
        queue = Inbox(directory: folder)
        check(try queue.next()?["name"] as? String == "b.JSON", "resume after restart")
        let ack = ["name":"b.JSON","status":"imported","digest":sha]
        check(try queue.finish(ack), "ack")
        check(try result("b.JSON")["status"] as? String == "imported", "receipt")
        check(try fm.contentsOfDirectory(atPath: work.path).isEmpty, "source removed only after ack")
        fails("cannot acknowledge twice") { _ = try queue.finish(ack) }
        check(try queue.next()?["error"] != nil, "reject invalid UTF8")
        let rejection = ["name":"a.json", "status":"rejected", "reason":"编码错误"]
        check(try queue.finish(rejection), "rejection")
        check(try Data(contentsOf: back.appendingPathComponent("a.json")) == Data([0xff, 0x99]), "preserve rejected bytes")
        try put("a.json", Data(repeating: 0, count: 10 * 1024 * 1024 + 1))
        check(try queue.next()?["error"] != nil, "size limit")
        check(try queue.finish(rejection), "rejection collision")
        check(try fm.contentsOfDirectory(atPath: back.path).count == 2, "preserve two rejected files")
        check(try fm.contentsOfDirectory(atPath: out.path).count == 3, "preserve receipt history")
        try put("retry.json", bytes)
        check(try queue.next() != nil, "new claim")
        let target = out.appendingPathComponent("retry.json.result.json")
        try fm.createDirectory(at: target, withIntermediateDirectories: false)
        let retry = ["name":"retry.json","status":"duplicate"]
        fails("cannot write invalid receipt location") { _ = try queue.finish(retry) }
        try fm.removeItem(at: target)
        check(try queue.next()?["name"] as? String == "retry.json", "receipt failure retains claim")
        check(try queue.finish(retry), "duplicate")
        check(try queue.next() == nil, "drained")
        try fm.removeItem(at: out)
        try fm.createSymbolicLink(at: out, withDestinationURL: inbox)
        fails("do not allow symlinked receipt directory") { _ = try queue.prepare() }
        print("Inbox tests passed")
    }
}
