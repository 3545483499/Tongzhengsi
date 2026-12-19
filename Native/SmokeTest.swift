#if DEBUG
import AppKit
import WebKit

/// ./build.sh --debug
/// ./build/通政司.app/Contents/MacOS/Tongzhengsi --smoke-test /tmp/new.png [test-script.js]
/// The optional file is an async function body. Its return value appears on stdout.
@MainActor
final class SmokeTest {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private let destination: URL
    private let script: URL?

    private init(destination: URL, script: URL?) {
        self.destination = destination
        self.script = script
    }

    static func fromArguments() -> SmokeTest? {
        let args = CommandLine.arguments
        guard let index = args.firstIndex(of: "--smoke-test") else { return nil }
        let paths = args.dropFirst(index + 1).map { URL(fileURLWithPath: $0) }
        guard let url = paths.first, url.pathExtension.lowercased() == "png" else {
            print("Expected --smoke-test /path/to/new.png [script.js]")
            exit(2)
        }
        return SmokeTest(destination: url, script: paths.dropFirst().first)
    }

    func startTimer() {
        // The integration test can run a real producer against this disposable
        // workspace. It cannot supply a directory for the app to read or clean.
        if CommandLine.arguments.contains("--print-test-workspace") {
            print(directory.path)
            fflush(stdout)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 40) {
            self.finish(error: "Timed out waiting for the page, script or snapshot")
        }
    }

    func capture(_ view: WKWebView) {
        Task { @MainActor in
            do {
                try await Task.sleep(nanoseconds: 500_000_000)
                if let script {
                    let js = try String(contentsOf: script, encoding: .utf8)
                    if let value = try await view.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page) {
                        print(value)
                    }
                }
                try await Task.sleep(nanoseconds: 500_000_000)
                let image = try await view.takeSnapshot(configuration: nil)
                guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                      let png = rep.representation(using: .png, properties: [:]) else {
                    finish(error: "Snapshot failed")
                }
                try png.write(to: destination, options: .withoutOverwriting)
                finish(error: nil)
            } catch {
                finish(error: "\(error as NSError)")
            }
        }
    }

    // Opt in to inspect the actual page export, in addition to the window.
    func exportForReview(_ data: Data) throws {
        guard CommandLine.arguments.contains("--capture-export") else { return }
        let url = destination.deletingPathExtension().appendingPathExtension("export.png")
        try data.write(to:url, options:.withoutOverwriting)
    }

    func finish(error: String?) -> Never {
        try? FileManager.default.removeItem(at: directory)
        if let error { print(error) }
        exit(error == nil ? 0 : 1)
    }
}
#endif
