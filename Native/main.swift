import AppKit
import WebKit
import UniformTypeIdentifiers

private let appName = "通政司"

/// Keep the mouse event until WebKit has delivered the asynchronous drag message.
private final class DashboardWindow: NSWindow {
    private var mouseDown: NSEvent?
    override func sendEvent(_ event: NSEvent) {
        if event.type == .leftMouseDown { mouseDown = event }
        if event.type == .leftMouseUp { mouseDown = nil }
        super.sendEvent(event)
    }

    func dragFromHeader() {
        guard let event = mouseDown, NSEvent.pressedMouseButtons & 1 != 0 else { return }
        mouseDown = nil
        if event.clickCount == 2 {
            performZoom(nil)
        } else {
            performDrag(with: event)
        }
    }
}

@MainActor
private final class Dashboard: NSObject, NSApplicationDelegate, NSWindowDelegate,
                               WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    private var window: DashboardWindow!
    private var view: WKWebView!
    private var storage: Storage!
    private var pages: PageStore!
    private var inbox: Inbox!
    private var inboxTimer: Timer?
    private var checkingInbox = false
    private let files = DispatchQueue(label: "local.tongzhengsi.files", qos: .userInitiated)
    private let webRoot = Bundle.main.resourceURL!.absoluteURL.appendingPathComponent("Web", isDirectory: true)
    private var startURL: URL { webRoot.appendingPathComponent("index.html") }
    private var ready = false
    private var quitting = false
    private var demo = false
    private var editorShortcuts: [(entry: NSMenuItem, action: Selector, command: String)] = []
#if DEBUG
    private let smoke = SmokeTest.fromArguments()
#endif

    func applicationDidFinishLaunching(_ notification: Notification) {
        var directory = URL.applicationSupportDirectory.appendingPathComponent(appName, isDirectory: true)
#if DEBUG
        if let smoke {
            demo = true
            directory = smoke.directory
            smoke.startTimer()
        }
#endif
        storage = Storage(directory: directory)
        pages = PageStore(directory: directory)
        inbox = Inbox(directory: directory)
        installMenus()

        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1440, height: 900)
        var size = NSSize(width: min(1360, screen.width - 32), height: min(888, screen.height - 24))
#if DEBUG
        if demo && CommandLine.arguments.contains("--small-window") {
            size = NSSize(width:980, height:680)
        }
#endif
        window = DashboardWindow(contentRect: NSRect(origin: .zero, size: size),
                                 styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                                 backing: .buffered, defer: false)
        window.delegate = self
        window.title = appName
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 980, height: 680)
        window.backgroundColor = NSColor(srgbRed: 0.97, green: 0.96, blue: 0.92, alpha: 1)
        window.center()
        if !demo { window.setFrameAutosaveName("DashboardWindow") }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let controller = config.userContentController
        controller.addScriptMessageHandler(self, contentWorld: .page, name: "dashboard")
        let bridge = """
        (() => {
          const channel = window.webkit.messageHandlers.dashboard;
          const call = (action, payload = {}) => channel.postMessage({ action, payload });
          Object.defineProperty(window, "Mac", { value: Object.freeze({ call }) });
        })();
        """
        controller.addUserScript(WKUserScript(source: bridge, injectionTime: .atDocumentStart,
                                              forMainFrameOnly: true))
        // Block non-local subresources in addition to HTML CSP and main-frame checks.
        let rules = """
        [
          {"trigger":{"url-filter":"^https?:"},"action":{"type":"block"}},
          {"trigger":{"url-filter":"^wss?:"},"action":{"type":"block"}},
          {"trigger":{"url-filter":"^ftp:"},"action":{"type":"block"}}
        ]
        """
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "TongzhengsiOffline",
            encodedContentRuleList: rules) { [weak self] list, error in
                guard let self else { return }
                guard let list else {
                    self.warn(error?.localizedDescription ?? "无法启动离线模式。")
                    NSApp.terminate(nil)
                    return
                }
                controller.add(list)
                self.view = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: config)
                self.view.navigationDelegate = self
                self.window.contentView = self.view
                self.window.makeFirstResponder(self.view)
                self.view.loadFileURL(self.startURL, allowingReadAccessTo: self.webRoot)
                if self.demo {
                    self.window.orderBack(nil)
                } else {
                    self.window.makeKeyAndOrderFront(nil)
                    NSApp.activate(ignoringOtherApps: true)
                }
            }
    }

    private func installMenus() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let menu = NSMenu(title: title)
            bar.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = menu
            return menu
        }
        func item(_ menu: NSMenu, _ title: String, _ key: String, _ action: Selector,
                  modifiers: NSEvent.ModifierFlags = [.command]) {
            let entry = menu.addItem(withTitle: title, action: action, keyEquivalent: key)
            entry.keyEquivalentModifierMask = modifiers
        }
        let app = menu(appName)
        item(app, "关于通政司", "", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        for (title, file) in [("开源许可 · GPL v3", "License.txt"),
                              ("第三方许可与致谢", "Web/vendor/NOTICE.txt")] {
            let entry = app.addItem(withTitle:title, action:#selector(readNotice(_:)), keyEquivalent:"")
            entry.target = self
            entry.representedObject = file
        }
        app.addItem(.separator())
        item(app, "隐藏通政司", "h", #selector(NSApplication.hide(_:)))
        item(app, "隐藏其他", "h", #selector(NSApplication.hideOtherApplications(_:)), modifiers: [.command, .option])
        item(app, "全部显示", "", #selector(NSApplication.unhideAllApplications(_:)))
        app.addItem(.separator())
        item(app, "退出通政司", "q", #selector(NSApplication.terminate(_:)))

        let file = menu("文件")
        for (title, key, command) in [("查看原始数据", "i", "view-source"),
                                      ("看板外观", ",", "appearance"),
                                      ("智能看板", "k", "smart"),
                                      ("查找指标…", "f", "smart-find"),
                                      ("编辑页面…", "e", "page-edit"),
                                      ("保存并展示页面", "s", "page-publish"),
                                      ("切换全景看台", "g", "stage"),
                                      ("图表工坊…", "j", "studio"),
                                      ("新建图表…", "t", "chart")] {
            let entry = file.addItem(withTitle: title, action: #selector(menuAction(_:)), keyEquivalent: key)
            entry.target = self
            entry.representedObject = command
        }
        file.addItem(.separator())
        item(file, "关闭窗口", "w", #selector(NSWindow.performClose(_:)))

        let edit = menu("编辑")
        func editable(_ title: String, _ key: String, _ action: Selector, _ command: String,
                      modifiers: NSEvent.ModifierFlags = [.command]) {
            let entry = edit.addItem(withTitle:title,action:action,keyEquivalent:key)
            entry.keyEquivalentModifierMask = modifiers
            editorShortcuts.append((entry,action,command))
        }
        editable("撤销", "z", Selector(("undo:")), "page-undo")
        editable("重做", "z", Selector(("redo:")), "page-redo", modifiers: [.shift, .command])
        edit.addItem(.separator())
        item(edit, "剪切", "x", #selector(NSText.cut(_:)))
        editable("拷贝", "c", #selector(NSText.copy(_:)), "page-copy")
        editable("粘贴", "v", #selector(NSText.paste(_:)), "page-paste")
        editable("全选", "a", #selector(NSText.selectAll(_:)), "page-all")

        let windows = menu("窗口")
        item(windows, "最小化", "m", #selector(NSWindow.performMiniaturize(_:)))
        item(windows, "缩放", "", #selector(NSWindow.performZoom(_:)))
        item(windows, "切换全屏", "f", #selector(NSWindow.toggleFullScreen(_:)), modifiers: [.control, .command])
        NSApp.windowsMenu = windows
        NSApp.mainMenu = bar
    }

    @objc private func readNotice(_ sender: NSMenuItem) {
        guard let root = Bundle.main.resourceURL, let file = sender.representedObject as? String else { return }
        NSWorkspace.shared.open(root.appendingPathComponent(file))
    }
    @objc private func menuAction(_ sender: NSMenuItem) {
        guard ready, !quitting, let command = sender.representedObject as? String else { return }
        send("mac-command", detail: command)
    }

    private func send(_ event: String, detail: Any) {
        view.callAsyncJavaScript("window.dispatchEvent(new CustomEvent(eventName, { detail }));",
                                 arguments: ["eventName": event, "detail": detail], in: nil, in: .page,
                                 completionHandler: nil)
    }

    // WebKit can throttle page timers when its window is minimized. Drive the
    // consumer from AppKit and allow at most one batch to be in flight.
    @objc private func pollInbox() {
        guard ready, !quitting, !checkingInbox else { return }
        checkingInbox = true
        view.callAsyncJavaScript("await window.drainInbox?.(); return true;",
                                 arguments: [:], in: nil, in: .page) { [weak self] _ in
            self?.checkingInbox = false
        }
    }

    private func warn(_ text: String) {
#if DEBUG
        if let smoke { smoke.finish(error: text) }
#endif
        let alert = NSAlert()
        alert.messageText = appName
        alert.informativeText = text
        alert.addButton(withTitle: "好")
        if let window, window.isVisible {
            alert.beginSheetModal(for: window)
        } else {
            alert.runModal()
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = action.targetFrame?.isMainFrame == true && action.request.url == startURL
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        webView.loadFileURL(startURL, allowingReadAccessTo: webRoot)
    }

    private typealias Reply = @MainActor (Any?, String?) -> Void

    // Keep file operations in submission order and off the window's event loop.
    private func perform(_ reply: @escaping Reply, _ operation: @escaping () throws -> Any) {
        files.async {
            let result = Result { try operation() }
            DispatchQueue.main.async {
                switch result {
                case .success(let value): reply(value, nil)
                case .failure(let error): reply(nil, error.localizedDescription)
                }
            }
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping @MainActor (Any?, String?) -> Void) {
        guard message.webView === view, message.frameInfo.isMainFrame,
              message.frameInfo.request.url == startURL,
              let body = message.body as? [String: Any], let action = body["action"] as? String,
              let payload = body["payload"] as? [String: Any] else {
            reply(nil, "无效的应用请求。")
            return
        }
        let store = storage!
        let layouts = pages!
        let queue = inbox!
        switch action {
        case "ready":
            reply(true, nil)
            if !ready {
                ready = true
                if inboxTimer == nil {
                    inboxTimer = Timer.scheduledTimer(timeInterval: 1.5, target: self,
                        selector: #selector(pollInbox), userInfo: nil, repeats: true)
                    inboxTimer?.tolerance = 0.25
                }
                pollInbox()
#if DEBUG
                smoke?.capture(view)
#endif
            }
        case "editorKeys":
            // Let AppKit continue to handle ordinary text editing in all fields.
            let on = payload["canvas"] as? Bool == true
            for (entry, action, command) in editorShortcuts {
                entry.target = on ? self : nil
                entry.action = on ? #selector(menuAction(_:)) : action
                entry.representedObject = on ? command : nil
            }
            reply(true,nil)
        case "fullscreen":
            reply(true, nil)
            window.toggleFullScreen(nil)
        case "drag":
            reply(true, nil)
            window.dragFromHeader()
        case "load":
            perform(reply) {
                let result = try store.load()
                if result.recovered {
                    DispatchQueue.main.async { self.warn("主文件无法读取，已恢复上一次保存的数据。") }
                }
                return (result.text as Any?) ?? NSNull()
            }
        case "pagesLoad":
            perform(reply) { try layouts.load(catalog: store.pageCatalog) }
        case "pagesSave":
            guard ready, let id = payload["projectId"] as? String, let text = payload["text"] as? String else {
                reply(nil, "缺少页面设置。"); return
            }
            perform(reply) {
                try layouts.save(project: id, text: text, catalog: store.pageCatalog)
                return true
            }
        case "seed":
            guard !ready, let text = payload["text"] as? String else {
                reply(nil, "工作区已初始化。"); return
            }
            perform(reply) { try store.seed(text); return true }
        case "save":
            guard let text = payload["text"] as? String else { reply(nil, "缺少工作区数据。"); return }
            perform(reply) {
                try store.save(text)
                return true
            }
        case "importBatch":
            guard let text = payload["text"] as? String, let digest = payload["digest"] as? String else {
                reply(nil, "缺少接入凭据。"); return
            }
            perform(reply) {
                let original = try queue.sourceText(for: digest)
                try store.importBatch(text, digest: digest, sourceText: original)
                return true
            }
        case "inboxNext":
            perform(reply) { (try queue.next() as Any?) ?? NSNull() }
        case "inboxFinish":
            perform(reply) { try queue.finish(payload) }
        case "copyText":
            guard let text = payload["text"] as? String else { reply(nil, "没有可复制的内容。"); return }
            NSPasteboard.general.clearContents()
            reply(NSPasteboard.general.setString(text, forType: .string), nil)
        case "export":
            guard let text = payload["text"] as? String, let name = payload["name"] as? String else {
                reply(nil, "缺少导出内容。")
                return
            }
            saveCopy(name, bytes: Data(text.utf8), image: false, reply: reply)
        case "stageImage", "pageImage":
            guard let name = payload["name"] as? String else {
                reply(nil, "图片名称有误。")
                return
            }
            let request = WKSnapshotConfiguration()
            request.afterScreenUpdates = true
            if action == "pageImage" {
                guard let w = payload["width"] as? Int, let h = payload["height"] as? Int,
                      (100...8192).contains(w), (1...64800).contains(h) else {
                    reply(nil, "无法取得页面范围。请调整窗口大小。"); return
                }
                // WebKit clips a rect outside the viewport. The renderer keeps
                // the original layout but temporarily fits it inside this rect.
                guard let fit = payload["factor"] as? Double, fit > 0, fit <= 1,
                      Double(w)*fit <= view.bounds.width+1, Double(h)*fit <= view.bounds.height+1 else {
                    reply(nil,"窗口尺寸已改变，请重试导出。"); return
                }
                request.rect = CGRect(x:0,y:0,width:Double(w)*fit,height:Double(h)*fit)
                // Limit the bitmap even on a Retina display with a very long layout.
                let scale = window.backingScaleFactor
                let pixels = min(2, sqrt(18_000_000.0 / Double(w*h)), 14_000.0 / Double(max(w,h)))
                guard pixels * Double(w) >= 550 else {
                    reply(nil, "页面过长，请把内容分成多个页面再导出。"); return
                }
                request.snapshotWidth = NSNumber(value:Double(w)*pixels/scale)
            }
            view.takeSnapshot(with: request) { [weak self] snapshot, error in
                guard let self, let data = snapshot?.tiffRepresentation,
                      let bitmap = NSBitmapImageRep(data: data),
                      let png = bitmap.representation(using: .png, properties: [:]) else {
                    reply(nil, error?.localizedDescription ?? "无法生成图片。")
                    return
                }
#if DEBUG
                if self.demo {
                    do { try self.smoke?.exportForReview(png) }
                    catch { reply(nil,error.localizedDescription); return }
                    reply(png.count > 1024, nil)
                    return
                }
#endif
                if action == "pageImage" { self.send("page-captured", detail:true) }
                self.saveCopy(name, bytes: png, image: true, reply: reply)
            }
        default: reply(nil, "未知的应用请求。")
        }
    }

    // Read-only copies always use a user-selected destination outside the data store.
    private func saveCopy(_ name: String, bytes: Data, image: Bool, reply: @escaping Reply) {
        let queue = inbox!
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name.replacingOccurrences(of: "/", with: "-")
            .replacingOccurrences(of: ":", with: "-")
        if image { panel.allowedContentTypes = [.png] }
        panel.prompt = "导出"
        panel.canCreateDirectories = true
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let url = panel.url else { reply(false, nil); return }
            self.perform(reply) {
                let workspace = queue.root.deletingLastPathComponent().resolvingSymlinksInPath()
                let destination = url.standardizedFileURL.resolvingSymlinksInPath().path
                guard !destination.hasPrefix(workspace.path + "/") else {
                    throw DashboardError("工作区为只读，请将副本导出到其他目录。")
                }
                try bytes.write(to: url, options: .atomic)
                return true
            }
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        // Start Cocoa's termination loop outside the current dispatch block.
        // Main-queue callbacks must still be able to deliver the last save.
        if !quitting {
            NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
        }
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard ready else { return .terminateNow }
        guard !quitting else { return .terminateCancel }
        quitting = true
        Task { @MainActor in
            do {
                _ = try await view.callAsyncJavaScript("await window.flushDashboard?.(); return true;",
                                                       arguments: [:], in: nil, contentWorld: .page)
                files.async { DispatchQueue.main.async { sender.reply(toApplicationShouldTerminate: true) } }
            } catch {
                let alert = NSAlert()
                alert.messageText = "未能保存全部更改"
                alert.informativeText = "退出将丢失尚未保存的内容。"
                alert.addButton(withTitle: "返回看板")
                alert.addButton(withTitle: "仍然退出")
                self.quitting = false
                sender.reply(toApplicationShouldTerminate: alert.runModal() == .alertSecondButtonReturn)
            }
        }
        return .terminateLater
    }
}

let app = NSApplication.shared
private let delegate = MainActor.assumeIsolated { Dashboard() }
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
