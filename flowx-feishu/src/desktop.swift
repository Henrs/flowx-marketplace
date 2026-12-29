import AppKit
import ApplicationServices
import CryptoKit

typealias JSON = [String: Any]
let feishu = "com.electron.lark"
let apps = ["desktop": feishu, "chrome": "com.google.Chrome", "safari": "com.apple.Safari"]
struct Problem: Error {
    let text: String
    var uncertain = false
    init(_ message: String, _ uncertain: Bool = false) {
        self.text = message
        self.uncertain = uncertain
    }
}
func trim(_ value: String) -> String {
    value.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
}
func compact(_ value: String) -> String {
    value.filter { !$0.isWhitespace && $0 != "\u{200B}" }
}
func isFeishu(_ url: URL?) -> Bool {
    guard let url, let host = url.host?.lowercased(), url.scheme == "https", url.user == nil,
        url.password == nil, url.port == nil || url.port == 443
    else { return false }
    return host == "feishu.cn" || host.hasSuffix(".feishu.cn")
}
func document(_ raw: String) -> String? {
    guard let url = URL(string: raw), isFeishu(url),
        url.path.range(of: "^/(docx|wiki)/[a-zA-Z0-9_-]+/?$", options: .regularExpression) != nil
    else { return nil }
    return "https://" + url.host!.lowercased() + "/" + url.pathComponents.dropFirst().joined(separator: "/")
}
func digest(_ parts: [String]) throws -> String {
    SHA256.hash(data: try JSONEncoder().encode(parts)).map { String(format: "%02x", $0) }.joined()
}
func running(_ bundle: String) -> NSRunningApplication? {
    let candidates = NSRunningApplication.runningApplications(withBundleIdentifier: bundle)
    return candidates.count == 1 ? candidates.first : nil
}

func get(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var out: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &out) == .success else { return nil }
    return out
}
func child(_ element: AXUIElement, _ key: String) -> AXUIElement? {
    guard let value = get(element, key), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}
func string(_ element: AXUIElement, _ key: String) -> String {
    (get(element, key) as? String) ?? ""
}
func urlOf(_ element: AXUIElement) -> String {
    let url = get(element, "AXURL")
    return (url as? URL)?.absoluteString ?? (url as? String) ?? ""
}
func canWrite(_ element: AXUIElement, _ key: String) -> Bool {
    var enabled = DarwinBoolean(false)
    return AXUIElementIsAttributeSettable(element, key as CFString, &enabled) == .success && enabled.boolValue
}
func change(_ element: AXUIElement, _ key: String, _ value: String) throws {
    guard AXUIElementSetAttributeValue(element, key as CFString, value as CFString) == .success else {
        throw Problem("无法确认文字是否写入，请核对当前内容。", true)
    }
}
func contains(_ root: AXUIElement, _ item: AXUIElement) -> Bool {
    var cursor: AXUIElement? = item
    for _ in 0..<80 {
        guard let at = cursor else { return false }
        if CFEqual(root, at) { return true }
        cursor = child(at, "AXParent")
    }
    return false
}

struct Row {
    var role: String
    var name: String
    var value = ""
    var element: AXUIElement? = nil
    var editor: Bool { role == "AXTextArea" || role == "AXTextField" }
}

struct Page {
    let source: String, title: String, address: String, identity: String
    let rows: [Row]
    var lines: [String] {
        rows.compactMap { row in
            let line = trim(row.editor ? row.value : row.name)
            return line.isEmpty ? nil : line
        }
    }
}

struct Window {
    let application: AXUIElement
    let window: AXUIElement
    let source: String
    let pid: pid_t
    init(_ source: String) throws {
        guard AXIsProcessTrusted() else { throw Problem("请允许辅助功能权限，或使用「等我复制」。") }
        guard let bundle = apps[source], let app = running(bundle) else { throw Problem("请打开指定客户端，并保持一个应用实例。") }
        self.source = source
        pid = app.processIdentifier
        application = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(application, 1.5)
        guard let window = child(application, "AXFocusedWindow"), (get(window, "AXMinimized") as? Bool) != true
        else { throw Problem("请先打开并选中目标窗口。") }
        self.window = window
    }
    func check() throws {
        guard let w = child(application, "AXFocusedWindow"), CFEqual(w, window),
            (get(w, "AXMinimized") as? Bool) != true
        else { throw Problem("目标窗口已变化。") }
    }
    func focused() throws -> AXUIElement {
        guard let item = child(application, "AXFocusedUIElement"), contains(window, item),
            string(item, "AXSubrole") != "AXSecureTextField"
        else { throw Problem("无法确定当前选区。") }
        return item
    }
    func webParent(_ item: AXUIElement) -> AXUIElement? {
        var cursor: AXUIElement? = item
        for _ in 0..<80 {
            guard let at = cursor else { return nil }
            if string(at, "AXRole") == "AXWebArea" { return at }
            cursor = child(at, "AXParent")
        }
        return nil
    }
    // Do not mix browser chrome, tabs, or content from sibling frames.
    func read(_ root: AXUIElement, discover: Bool) throws -> ([AXUIElement], [Row]) {
        var areas: [AXUIElement] = []
        var rows: [Row] = []
        var count = 0
        func walk(_ item: AXUIElement, _ depth: Int) throws {
            count += 1
            guard count <= 3500 && depth < 80 else { throw Problem("页面过大，请缩小范围或使用选区。") }
            let role = string(item, "AXRole")
            if (get(item, "AXHidden") as? Bool) == true { return }
            if role == "AXWebArea" && (discover || depth > 0) {
                areas.append(item)
                return
            }
            if !discover {
                if role == "AXStaticText" || role == "AXHeading" || role == "AXButton" || role == "AXTextArea"
                    || role == "AXTextField" || role == "AXLink" || role == "AXCheckBox" || role == "AXPopUpButton"
                    || role == "AXRadioButton" || role == "AXComboBox"
                {
                    if string(item, "AXSubrole") == "AXSecureTextField" { throw Problem("请离开凭据输入页。") }
                    let value = string(item, "AXValue")
                    var name = string(item, "AXTitle")
                    if name.isEmpty { name = string(item, "AXDescription") }
                    if name.isEmpty && role != "AXTextArea" && role != "AXTextField" { name = value }
                    rows.append(Row(role: role, name: trim(name), value: value, element: item))
                    if role != "AXHeading" && !(role == "AXLink" && name.isEmpty) { return }
                }
            }
            let children = get(item, "AXChildren") as? [AXUIElement] ?? []
            for item in children { try walk(item, depth + 1) }
        }
        try walk(root, 0)
        return (areas, rows)
    }
    func page(doc: String?, report: Bool) throws -> Page {
        let all = try read(window, discover: true).0
        var areas = all.filter { element in
            let address = urlOf(element)
            if let doc { return document(address) == doc }
            if report, let link = URL(string: address),
                document(address) != nil
                    || ["/base/", "/sheets/", "/doc/", "/slides/"].contains(where: link.path.hasPrefix)
            {
                return false
            }
            return isFeishu(URL(string: address)) || (source == "desktop" && address.isEmpty)
        }
        if all.isEmpty && source == "desktop" && doc == nil && !report { areas = [window] }
        guard areas.count == 1, let area = areas.first else { throw Problem("未能识别唯一的飞书页面，请单独打开目标页并检查链接。") }
        let (nested, rows) = try read(area, discover: false)
        if report && !nested.isEmpty { throw Problem("汇报页含无法核对的嵌套页面。") }
        try check()
        let title = string(area, "AXTitle")
        let identity = [
            String(pid), string(window, "AXTitle"), string(window, "AXIdentifier"), string(area, "AXIdentifier"),
        ]
        return Page(
            source: source, title: title.isEmpty ? string(window, "AXTitle") : title,
            address: urlOf(area), identity: try digest(identity), rows: rows)
    }
}

func matchesLabel(_ actual: String, _ expected: String) -> Bool {
    let value = compact(actual).trimmingCharacters(in: CharacterSet(charactersIn: "*＊"))
    let name = compact(expected)
    return !name.isEmpty && (value == name || ["（", "(", ":", "："].contains { value.hasPrefix(name + $0) })
}

struct Form {
    var result: JSON
    var editors: [Row]
    var button: Row
    var values: [String]
}

// Work only with a single recognizable report editor. A summary table is not a form.
func inspect(_ page: Page, template: String, fields: [[String: String]]?, filling: Bool = false) throws -> Form {
    let controls = page.rows.filter { $0.role == "AXButton" && $0.name == "提交" }
    let meta = page.rows.filter { !$0.editor }.map { $0.name }.filter { !$0.isEmpty }
    let recipient = meta.firstIndex { line in ["汇报给", "汇报对象"].contains { matchesLabel(line, $0) } }
    guard !template.isEmpty, meta.contains(template) || page.title == template,
        page.title.contains("汇报") || meta.contains("写汇报") || meta.contains("汇报"),
        recipient != nil || meta.contains("导入上篇"),
        controls.count == 1, let button = controls.first
    else { throw Problem("无法核对汇报模板、页面标记或唯一提交按钮。请打开「写汇报」的填写页。") }
    guard
        !page.rows.contains(where: { ["AXRadioButton", "AXComboBox", "AXPopUpButton", "AXCheckBox"].contains($0.role) })
    else { throw Problem("表单含未支持的非文本控件，已停止自动填报。") }
    var editors: [Row] = []
    var names: [String] = []
    var pending = ""
    for row in page.rows {
        if row.editor {
            let name = row.name.isEmpty ? pending : row.name
            guard !name.isEmpty else { throw Problem("无法识别栏目名。") }
            editors.append(row)
            names.append(name)
            pending = ""
        } else if ["AXStaticText", "AXHeading"].contains(row.role) && !["*", "＊", ""].contains(row.name) {
            pending = row.name
        } else if row.role == "AXButton" {
            pending = ""
        }
    }
    guard !editors.isEmpty && editors.count <= 30 && Set(names.map(compact)).count == editors.count,
        fields == nil || fields!.count == editors.count
    else { throw Problem("栏目数量不一致或标题重复，请先读取汇报草稿。") }
    var result: [[String: String]] = []
    var wanted: [String] = []
    for (i, editor) in editors.enumerated() {
        let value = trim(editor.value)
        if let fields {
            let found = fields.filter { matchesLabel(names[i], $0["label"] ?? "") }
            guard found.count == 1, let label = found[0]["label"],
                names.filter({ matchesLabel($0, label) }).count == 1,
                let expected = found[0]["value"], !trim(expected).isEmpty
            else { throw Problem("栏目未能唯一匹配。") }
            guard (filling && value.isEmpty) || value == trim(expected) else {
                throw Problem("「" + names[i] + "」已有不同内容，请核对草稿。")
            }
            wanted.append(expected)
        }
        result.append(["label": names[i], "value": value])
    }
    let identity =
        [page.source, page.identity, page.title, page.address, template]
        + page.rows.flatMap { [$0.role, $0.name, $0.value] }
    let context = meta.filter { !names.contains($0) && $0 != "提交" && $0 != template }
    guard context.count <= 100 && context.joined().count <= 6000 else { throw Problem("汇报页信息过多，请单独打开填写页。") }
    let data: JSON = [
        "source": page.source, "template": template, "fields": result, "context": context,
        "fingerprint": try digest(identity),
    ]
    return Form(result: data, editors: editors, button: button, values: wanted)
}

func hasRecipient(_ context: [String]) -> Bool {
    for (i, line) in context.enumerated() {
        let pieces = line.split(whereSeparator: { $0 == ":" || $0 == "：" })
        guard let first = pieces.first, ["汇报给", "汇报对象"].contains(compact(String(first))) else { continue }
        let name = pieces.count > 1 ? trim(String(pieces[1])) : (i + 1 < context.count ? context[i + 1] : "")
        if !name.isEmpty && !["抄送", "请选择", "提交", "选择人员", "导入上篇", "添加", "未选择"].contains(where: name.hasPrefix) {
            return true
        }
    }
    return false
}
func verify(_ form: Form, _ fingerprint: String?) throws {
    guard let actual = form.result["fingerprint"] as? String, actual == fingerprint else {
        throw Problem("确认后页面已变化，请重新核对。")
    }
}
func report(_ window: Window, _ action: String, _ input: JSON) throws -> JSON {
    guard let template = input["template"] as? String else { throw Problem("缺少模板名。") }
    let fields = input["fields"] as? [[String: String]]
    if action != "reportRead" && fields == nil { throw Problem("缺少汇报栏目。") }
    func read(_ fill: Bool = false) throws -> Form {
        try inspect(window.page(doc: nil, report: true), template: template, fields: fields, filling: fill)
    }
    let form = try read(action == "reportFill")
    if action == "reportFill" {
        let indexes = form.editors.indices.filter { trim(form.editors[$0].value).isEmpty }
        for i in indexes {
            guard let element = form.editors[i].element, canWrite(element, "AXValue"),
                get(element, "AXValue") is String
            else {
                throw Problem("此编辑器未开放可读写文本。请在飞书手填后使用「确认汇报」。")
            }
        }
        var changed = false
        do {
            for i in indexes {
                try window.check()
                let element = form.editors[i].element!
                guard contains(window.window, element), let value = get(element, "AXValue") as? String,
                    trim(value).isEmpty
                else { throw Problem("草稿已变化。") }
                changed = true
                try change(element, "AXValue", form.values[i])
                Thread.sleep(forTimeInterval: 0.12)
                guard trim(string(element, "AXValue")) == trim(form.values[i]) else { throw Problem("回读不匹配。") }
            }
            return try read().result
        } catch {
            if changed { throw Problem("未能核实所有栏目的写入结果，请检查自动保存的草稿。未点击提交。", true) }
            throw error
        }
    }
    if action == "reportReview" || action == "reportSubmit" {
        let context = form.result["context"] as? [String] ?? []
        // A missing or unreadable recipient cannot be approved. Never infer it from the template.
        guard hasRecipient(context) else { throw Problem("无法核实汇报接收人，请在飞书检查后手动提交。") }
    }
    if action == "reportSubmit" {
        try verify(form, input["fingerprint"] as? String)
        guard let button = form.button.element, contains(window.window, button),
            get(button, "AXEnabled") as? Bool == true,
            [string(button, "AXTitle"), string(button, "AXDescription"), string(button, "AXValue")].contains("提交")
        else { throw Problem("提交按钮不可用或已经变化。") }
        for (i, row) in form.editors.enumerated() {
            guard let element = row.element, contains(window.window, element),
                trim(string(element, "AXValue")) == trim(form.values[i])
            else { throw Problem("有栏目已变化。") }
        }
        try window.check()
        guard AXUIElementPerformAction(button, kAXPressAction as CFString) == .success
        else { throw Problem("点击结果未知，请检查飞书提交记录，不要重复提交。", true) }
        return ["state": "clicked"]
    }
    return form.result
}
func edit(_ window: Window, _ input: JSON, _ link: String) throws -> JSON {
    let item = try window.focused()
    guard let area = window.webParent(item), document(urlOf(area)) == link,
        string(item, "AXRole") == "AXTextArea",
        let expected = input["expected"] as? String, !expected.isEmpty, let text = input["text"] as? String,
        !text.isEmpty, string(item, "AXSelectedText") == expected, canWrite(item, "AXSelectedText"),
        let old = get(item, "AXValue") as? String, old.components(separatedBy: expected).count == 2
    else { throw Problem("请核对文档、唯一选区和编辑权限。当前控件必须允许选区写入和回读。") }
    let mode = input["mode"] as? String
    let replacement = mode == "before" ? text + expected : mode == "after" ? expected + text : text
    let newValue = old.replacingOccurrences(of: expected, with: replacement)
    guard old != newValue, CFEqual(try window.focused(), item), string(item, "AXSelectedText") == expected,
        document(urlOf(area)) == link, string(item, "AXValue") == old
    else { throw Problem("选区已变化或没有修改。") }
    try window.check()
    try change(item, "AXSelectedText", replacement)
    Thread.sleep(forTimeInterval: 0.2)
    guard string(item, "AXValue") == newValue else { throw Problem("文档修改结果未知，请核实原文。", true) }
    return ["state": "edited"]
}

func execute(_ input: JSON) throws -> JSON {
    let action = input["action"] as? String ?? ""
    let source = input["source"] as? String ?? "desktop"
    let workspace = NSWorkspace.shared
    switch action {
    case "status":
        return [
            "accessibility": AXIsProcessTrusted(),
            "installed": workspace.urlForApplication(withBundleIdentifier: feishu) != nil,
            "running": running(feishu) != nil,
        ]
    case "copyIn":
        let board = NSPasteboard.general
        let original = board.changeCount
        let until = ProcessInfo.processInfo.systemUptime + 120
        while ProcessInfo.processInfo.systemUptime < until {
            Thread.sleep(forTimeInterval: 0.1)
            let stamp = board.changeCount
            if stamp == original { continue }
            guard workspace.frontmostApplication?.bundleIdentifier == feishu,
                let text = board.string(forType: .string), !trim(text).isEmpty,
                board.changeCount == stamp, workspace.frontmostApplication?.bundleIdentifier == feishu
            else { throw Problem("下一次复制未能核对为飞书前台的纯文本。") }
            return ["text": text]
        }
        throw Problem("等待复制已超时。")
    case "docOpen":
        guard let raw = input["document"] as? String, let link = document(raw),
            let encoded = link.addingPercentEncoding(withAllowedCharacters: .alphanumerics),
            let url = URL(string: "https://applink.feishu.cn/client/web_url/open?mode=window&url=" + encoded),
            workspace.open(url)
        else { throw Problem("未能打开飞书文档链接。") }
        return ["state": "requested"]
    default: break
    }
    let window = try Window(source)
    switch action {
    case "reportRead", "reportReview", "reportFill", "reportSubmit":
        return try report(window, action, input)
    case "selection":
        let item = try window.focused()
        let area = window.webParent(item)
        guard source == "desktop" || isFeishu(URL(string: area.map(urlOf) ?? "")) else { throw Problem("请先进入飞书页面。") }
        var selection = string(item, "AXSelectedText")
        if selection.isEmpty, let area { selection = string(area, "AXSelectedText") }
        guard !trim(selection).isEmpty else { throw Problem("无法读取选区。请改用「等我复制」。") }
        return ["text": selection, "title": string(window.window, "AXTitle")]
    case "docRead", "docEdit", "visible":
        let doc = document(input["document"] as? String ?? "")
        if action != "visible" && doc == nil { throw Problem("无效文档链接。") }
        if action == "docEdit" { return try edit(window, input, doc!) }
        let page = try window.page(doc: doc, report: false)
        var lines = page.lines
        guard !lines.isEmpty else { throw Problem("未读取到文本。") }
        if action == "visible" {
            guard let marker = input["marker"] as? String, !marker.isEmpty,
                ([page.title] + lines).contains(where: { $0.contains(marker) })
            else { throw Problem("页面标记不匹配。") }
            if let word = input["keyword"] as? String { lines = lines.filter { $0.contains(word) } }
        }
        return [
            "title": page.title, "text": lines.joined(separator: "\n"), "items": lines, "count": lines.count,
            "scope": "visible",
        ]
    default: throw Problem("不支持的操作。")
    }
}

#if !FIXTURES
    func output(_ payload: JSON) {
        if let data = try? JSONSerialization.data(withJSONObject: payload) { FileHandle.standardOutput.write(data) }
    }
    do {
        guard
            let input = try JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile()) as? JSON
        else { throw Problem("无效输入。") }
        output(["result": try execute(input)])
    } catch let issue as Problem {
        output(["error": issue.text, "uncertain": issue.uncertain])
    } catch {
        output(["error": "无法核对飞书页面。"])
    }
#endif
