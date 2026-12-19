import Foundation
import CryptoKit
import Darwin

/// Confined to the bridge's serial file queue. Only a native directory listing can
/// supply a path. A receipt can acknowledge an existing claim, never select a file.
final class Inbox {
    private let workspace: URL
    let root: URL
    private var incoming: URL { root.appendingPathComponent("收件箱", isDirectory: true) }
    private var working: URL { root.appendingPathComponent("处理中", isDirectory: true) }
    private var receipts: URL { root.appendingPathComponent("回执", isDirectory: true) }
    private var returned: URL { root.appendingPathComponent("退回", isDirectory: true) }
    private let fm = FileManager.default
    private let maxBytes = 10 * 1024 * 1024
    private var claim: (file: URL, info: stat, digest: String?)?

    init(directory: URL) {
        workspace = directory
        root = directory.appendingPathComponent("自动导入", isDirectory: true)
    }

    private struct Failure: LocalizedError {
        var message: String
        init(_ message: String) { self.message = message }
        var errorDescription: String? { message }
    }

    private func metadata(_ url: URL) throws -> stat? {
        var value = stat()
        if lstat(url.path, &value) == 0 { return value }
        if errno == ENOENT { return nil }
        throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
    }

    private func unchanged(_ a: stat, _ b: stat) -> Bool {
        a.st_dev == b.st_dev && a.st_ino == b.st_ino && a.st_size == b.st_size &&
        a.st_mtimespec.tv_sec == b.st_mtimespec.tv_sec && a.st_mtimespec.tv_nsec == b.st_mtimespec.tv_nsec
    }

    @discardableResult
    func prepare() throws -> String {
        for dir in [workspace, root, incoming, working, receipts, returned] {
            if let info = try metadata(dir) {
                guard info.st_mode & S_IFMT == S_IFDIR else {
                    throw Failure("自动导入路径必须为本地目录，请检查 \(dir.path)。")
                }
            } else {
                try fm.createDirectory(at: dir, withIntermediateDirectories: dir == workspace,
                                       attributes: [.posixPermissions: 0o700])
            }
        }
        return incoming.path
    }

    private func oldest(in directory: URL) throws -> URL? {
        let names = try fm.contentsOfDirectory(atPath: directory.path)
        var oldest: (url: URL, time: timespec)?
        for name in names where !name.hasPrefix(".") && name.lowercased().hasSuffix(".json") {
            let file = directory.appendingPathComponent(name, isDirectory: false)
            guard let info = try metadata(file), info.st_mode & S_IFMT == S_IFREG else { continue }
            if directory == incoming, try metadata(working.appendingPathComponent(name)) != nil { continue }
            let time = info.st_mtimespec
            if let prior = oldest,
               (prior.time.tv_sec, prior.time.tv_nsec, prior.url.lastPathComponent) <=
               (time.tv_sec, time.tv_nsec, name) { continue }
            oldest = (file, time)
        }
        return oldest?.url
    }

    private func hash(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    func next() throws -> [String: Any]? {
        try prepare()
        let file: URL
        if let pending = try oldest(in: working) {
            file = pending
        } else if let source = try oldest(in: incoming) {
            file = working.appendingPathComponent(source.lastPathComponent, isDirectory: false)
            // Atomic claim, never overwrite an in-flight submission with the same name.
            if renamex_np(source.path, file.path, UInt32(RENAME_EXCL)) != 0 {
                if errno == ENOENT || errno == EEXIST { return nil }
                throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
            }
        } else {
            claim = nil
            return nil
        }
        guard let info = try metadata(file), info.st_mode & S_IFMT == S_IFREG else { return nil }
        let name = file.lastPathComponent
        claim = (file, info, nil)
        if info.st_size > maxBytes { return ["name": name, "error": "单个自动导入文件不能超过 10 MiB。"] }
        let fd = Darwin.open(file.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else {
            if errno == EACCES { return ["name": name, "error": "没有该文件的读取权限。"] }
            throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
        }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var opened = stat()
        guard fstat(fd, &opened) == 0, unchanged(info, opened), opened.st_mode & S_IFMT == S_IFREG else {
            throw Failure("收件文件已变化，将重新读取。")
        }
        let data = try handle.read(upToCount: maxBytes + 1) ?? Data()
        guard data.count == info.st_size, fstat(fd, &opened) == 0, unchanged(info, opened) else {
            throw Failure("请完整写入文件后再移入收件箱。")
        }
        guard var text = String(data: data, encoding: .utf8), !text.utf8.contains(0) else {
            return ["name": name, "error": "请使用 UTF-8 编码的 JSON 文件。"]
        }
        if text.first == "\u{FEFF}" { text.removeFirst() }
        let digest = hash(data)
        claim?.digest = digest
        return ["name": name, "text": text, "digest": digest]
    }

    // A chart save never supplies its own source. Bind data changes to the
    // exact UTF-8 bytes of the native file that is currently being consumed.
    func sourceText(for digest: String) throws -> String {
        guard let pending = claim, pending.digest == digest,
              let info = try metadata(pending.file), unchanged(info, pending.info),
              info.st_mode & S_IFMT == S_IFREG else {
            throw Failure("只有自动接入的当前批次可以写入数据。")
        }
        let data = try Data(contentsOf: pending.file)
        guard hash(data) == digest, var text = String(data: data, encoding: .utf8) else {
            throw Failure("接入文件发生变化。")
        }
        if text.first == "\u{FEFF}" { text.removeFirst() }
        return text
    }

    func finish(_ receipt: [String: Any]) throws -> Bool {
        try prepare()
        guard let current = claim, let name = receipt["name"] as? String, name == current.file.lastPathComponent,
              let status = receipt["status"] as? String,
              ["imported", "duplicate", "rejected"].contains(status),
              status == "rejected" || current.digest != nil,
              let info = try metadata(current.file), unchanged(info, current.info),
              info.st_mode & S_IFMT == S_IFREG else {
            throw Failure("自动导入回执与处理中任务不匹配。")
        }
        if let digest = receipt["digest"] as? String, let expected = current.digest, digest != expected {
            throw Failure("收件内容已变化，请重新处理。")
        }
        var result = receipt
        result.removeValue(forKey: "digest")
        var rejectedFile = returned.appendingPathComponent(name, isDirectory: false)
        if status == "rejected" {
            if try metadata(rejectedFile) != nil {
                rejectedFile = returned.appendingPathComponent("退回-\(UUID().uuidString).json")
            }
            result["returnedName"] = rejectedFile.lastPathComponent
        }
        // Keep the original name whenever possible. A long input name must not block the queue.
        let base = name.utf8.count <= 243 ? name : hash(Data(name.utf8))
        let url = receipts.appendingPathComponent(base + ".result.json")
        let data = try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
        if let existing = try metadata(url) {
            guard existing.st_mode & S_IFMT == S_IFREG else { throw Failure("回执路径异常，请检查回执目录。") }
            // Preserve the previous receipt if a producer reused a filename.
            let prior = receipts.appendingPathComponent("历史-\(UUID().uuidString).result.json")
            try fm.linkItem(at: url, to: prior)
        }
        // Publish only after the dashboard has been saved. On write failure keep
        // the claim for replay. The dashboard deduplicates already committed IDs.
        try data.write(to: url, options: .atomic)
        if status == "rejected" {
            if renamex_np(current.file.path, rejectedFile.path, UInt32(RENAME_EXCL)) != 0 {
                throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
            }
        } else if unlink(current.file.path) != 0 {
            throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
        }
        claim = nil
        return true
    }
}
