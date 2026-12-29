func row(_ name: String) -> Row { Row(role: "AXStaticText", name: name) }
let sample = [
    row("研发日报"), row("汇报给"), row("测试负责人"),
    row("计划（请列出重点）"), Row(role: "AXTextArea", name: "", value: "计划一"),
    Row(role: "AXTextField", name: "进度", value: "完成"),
    Row(role: "AXButton", name: "提交"),
]
func testPage(_ rows: [Row]) -> Page {
    Page(source: "desktop", title: "汇报", address: "https://example.feishu.cn/", identity: "fixture", rows: rows)
}
let columns = [["label": "进度", "value": "完成"], ["label": "计划", "value": "计划一"]]
func examine(_ rows: [Row], fill: Bool = false) throws -> Form {
    try inspect(testPage(rows), template: "研发日报", fields: columns, filling: fill)
}
func rejects<T>(_ block: () throws -> T) {
    do {
        _ = try block()
        fatalError("unexpectedly accepted")
    } catch {}
}
let complete = try examine(sample)
let fingerprint = complete.result["fingerprint"] as? String
try verify(complete, fingerprint)
precondition(complete.values == ["计划一", "完成"])
rejects { try examine(sample + [Row(role: "AXButton", name: "提交")]) }
rejects { try examine(sample + [Row(role: "AXComboBox", name: "负责人")]) }
rejects { try examine([row("人员"), row("本周重点事项"), row("下周重点事项"), row("需支持事项")]) }
rejects { try inspect(testPage(sample), template: "另一模板", fields: columns) }
rejects { try inspect(testPage(sample), template: "研发日报", fields: [columns[1], columns[1]]) }
var changed = sample
changed[2] = row("其他接收人")
rejects { try verify(examine(changed), fingerprint) }
changed[4].value = "已有草稿"
rejects { try examine(changed, fill: true) }
changed[4].value = ""
_ = try examine(changed, fill: true)
rejects { try examine(changed) }
precondition(document("https://fs.feishu.cn/docx/ABC?x=1") == "https://fs.feishu.cn/docx/ABC")
precondition(document("https://feishu.cn.example.org/docx/ABC") == nil)
precondition(hasRecipient(["汇报给：测试负责人"]))
precondition(hasRecipient(["汇报给", "负责人"]))
precondition(!hasRecipient(["汇报给", "请选择人员"]))
precondition(!hasRecipient(["导入上篇"]))
