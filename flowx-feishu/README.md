# Flowx 飞书插件

复用 Mac 上已登录的飞书。工作流可以读选区、整理表格、编辑文档选区，或在「汇报」中填写文本栏目。支持用自定义页面启动流程和确认汇报。共 19 个节点，不需要自建应用、OAuth 服务、App Secret 或机器人。

**适用范围**　依赖 macOS 辅助功能对当前窗口开放的内容。插件不会读取客户端数据库、Cookie 或令牌。页面无法核实时停止，不按坐标点击，不模拟回车，不发送聊天消息。Apps 连接只检查客户端安装情况，不能识别当前登录的账号或组织。

## 第一次使用

1. Mac 上安装飞书、Xcode 命令行工具（可用 `xcode-select --install` 安装），登录目标组织。插件用系统的 `/usr/bin/swift` 执行随包提供的源码，首次启动可能需要等候编译缓存。
2. 在 Flowx「插件 → 安装插件」选择本目录。已有同名旧版时先备份用到它的工作流，再用新目录更新。旧版 OAuth、任务接口与消息节点不再提供。需要开启 `flowx-apps`、`flowx-runtime` 和 `flowx-nodes`。
3. 在「Apps → 飞书」连接。到「系统设置 → 隐私与安全性 → 辅助功能」允许运行 Flowx 的应用，再回到详情点「重新检测」。系统是否授予权限以该主机实际检测结果为准。此权限可控制其他应用，只授予可信程序。
4. 第一次建议导入 [表格生成汇报草稿](examples/from-table.flowx.json)。启动后，等「等我复制」开始等待，切到飞书复制带「事项」「状态」表头的一块表格。状态值用「完成」「待办」。此例只输出预览，无需辅助功能权限。列名、筛选值和栏目名都可以在节点中改。

## 在工作台提交周报

1. 进入飞书「工作台 → 汇报 → 写汇报」打开模板，核对组织、周期和接收人。汇总列表只能用来查看历史。保持填写页为飞书当前窗口，避免多个模板同时打开。
2. 可先运行「读取汇报草稿」节点，填上实际模板标题，查看识别到的栏目。**这是只读检查**。若不支持该页面，可改用已登录的 Chrome 或 Safari 当前飞书网页，把同一流程中各个页面节点的来源改成同一个浏览器。
3. 导入 [三栏周报](examples/weekly.flowx.json)。手动运行输入示例如下，把模板名称和内容换成自己的。每行一项，本周和下周各最多 3 项，需支持事项最多 2 项，留空写「暂无」。不会自动截断超出部分。

```json
{
  "template": "团队周报",
  "current": "完成上线验收，关闭遗留问题\n整理交付清单，明确责任人",
  "next": "验证首批反馈\n推进下个版本评审",
  "support": ""
}
```

4. 填写节点先检查全部字段，只填空白栏，相同内容跳过，不覆盖不同的草稿。飞书可能自动保存。核对节点重新读取页面，展示栏目、接收人等可见信息。核对实际页面后在 Flowx 中应答 `true` 才会点击「提交」，`false` 取消。取消会保留已经填写的草稿。
5. 「提交汇报」必须是「确认汇报」的**直接下一步**。插件核对同一次运行的上一条等待记录和明确答复、10 分钟时限、进程与窗口信息、页面地址、模板、可见上下文、各栏文本及唯一可用的提交按钮。确认后请勿切换目标。重试不会再次点击。返回 `clicked` 仅代表系统接受了按钮操作，若飞书弹出二次确认请手动处理。以「汇报」提交记录为准，先核实再重跑。

**重要限制**　飞书说明已提交的汇报本人无法撤回。无法识别接收人、控件不开放、页面变化或存在未支持的表单控件时，请停止自动提交。可写入的范围是 1–30 个有明确标题、可回读的文本输入框，不自动操作人员选择器、日期选择器、图片、附件、富文本格式或自定义交互。若不可写但能核对，可手填后仅使用确认和提交两步。连读取也受限时，在飞书手动填写和提交。

## 适配不同团队

[自定义汇报](examples/custom.flowx.json) 接收任意文本栏目。标题要与填写页一致，可省略标题末尾括号或冒号后的说明。请把所有文本栏目列全。按名称对应，输入顺序可以不同。示例中的数量和字数约束均为自定规则。

```json
{
  "template": "项目日报",
  "rules": [
    { "label": "今日交付", "value": "上线\n验收", "maxItems": 5, "numbered": true },
    { "label": "阻塞", "value": "", "empty": "无", "maxLength": 120 }
  ]
}
```

如果更喜欢用画布搭建，串联多个「添加栏目」。第一步只填标题和内容，下一步把前一节点的 `fields` 接到栏目列表。将最后一步的 `fields` 传入「填写汇报」和「确认汇报」。需要仅生成草稿时，去掉最后的确认和提交两步。

| 节点 | 用法 |
| --- | --- |
| `feishu.status` | 查看安装、运行和辅助功能权限，不读取账号 |
| `feishu.selection`、`feishu.visible` | 读取选区，或按页面标记读取可访问文本，可逐行筛选关键词 |
| `feishu.copyIn` | 启动后最多等 120 秒，接收飞书在前台时新复制的文本，不取之前的内容。前台应用检查无法鉴定剪贴板写入来源，请暂停其他复制操作 |
| `feishu.table`、`feishu.column` | [解析带表头的 TSV 或 CSV](examples/read-table.flowx.json)，上限 2000 行、100 列。按另一列精确筛选，提取目标列并可选去重 |
| `feishu.extract` | 用起止标题提取文本，支持指定第几次出现 |
| `feishu.history` | 从含人员和三栏表头的复制文本提取指定人员的历史及计划 |
| `feishu.week`、`feishu.weekly` | 北京时间周一至周日的周期、三栏周报预设 |
| `feishu.section`、`feishu.compose` | 逐栏添加或一次接收规则数组，输出 fields 和 text |
| `feishu.reportRead`、`feishu.reportFill` | 读取当前汇报表单或按标题填写空白文本栏 |
| `feishu.reportReview`、`feishu.reportSubmit` | 等待 Flowx 确认，再核对页面并尝试点击一次 |
| `feishu.docOpen`、`feishu.docRead` | 请求通过官方 AppLink 打开文档，或对照链接读取当前文档可访问文本。浏览器可能要求确认打开，需等待加载 |
| `feishu.docEdit` | [编辑文档选区](examples/document.flowx.json)，支持替换、前插、后插。核对当前链接、唯一原文及可编辑文本区，修改后回读 |

文档示例的运行输入为 `{"document":"https://team.feishu.cn/docx/Example","text":"新文字"}`。先在目标文档选中原文，核对后确认。支持新版文档和知识库的原始链接。不处理短链接、旧版文档和表格链接。仅在选区所属文本区支持系统选区读写时可修改，纯文本替换可能改变原有格式。本机回读成功不能证明云端保存完成。

读取范围以当前应用通过辅助功能公开的文本为准，可能包含导航文字，可能缺失图片、虚拟列表、未加载内容或嵌套页面。不会自动下载整个租户的数据。插件串行使用窗口。Flowx 会保存工作流输入、输出和审批内容，请限制主机及历史访问权限。断开连接会取消正在执行的辅助程序，无法撤销已经完成的写入。

## 让另一个页面调用工作流

本插件发布客户端服务 `feishu`。在自己的页面插件中声明 `inject = ['slots', 'shell', 'feishu']`。将 [页面示例](examples/page.js) 放到该页面的 `client.modules/page.js`。导入「自定义汇报」后，右键工作流复制 ID，替换下方示例值。模板与栏目由页面提供。

```js
import { reportPage } from './client.modules/page.js'
export const inject = ['slots', 'shell', 'feishu']
export function apply(ctx) {
  ctx.shell.registerPage({ id: 'team-report', label: '团队日报', icon: '✎', cache: 'default' },
    () => reportPage(ctx, '替换为工作流 ID', '研发日报', ['进展', '风险', '计划']))
}
```

自定义交互可直接调用 `ctx.get('feishu')` 提供的 `start(definitionId, input, signal)`、`read(runId, signal)` 和 `review(runId, signal)`。最后一个方法仅在等待汇报确认时返回快照，展示快照后由用户点击调用 `decide(true)` 或 `decide(false)`。页面通过 Flowx 标准运行接口工作，没有直接点击飞书按钮的 HTTP 接口。关闭页面不取消运行，可在 Flowx 历史中继续。

## 依据和验证

- [快速上手飞书汇报](https://www.feishu.cn/hc/zh-CN/articles/360043028774)和[设置汇报规则](https://www.feishu.cn/hc/zh-CN/articles/360049067937)说明填写、自动保存、提交和企业自定义规则。
- [使用飞书网页版](https://www.feishu.cn/hc/zh-CN/articles/360040080753)、[表格快捷键](https://www.feishu.cn/hc/zh-CN/articles/661397729819)、[文档快捷键](https://www.feishu.cn/hc/en-US/articles/500625665207-use-keyboard-shortcuts-in-docs)、[应用内打开网页的 AppLink 结构](https://open.feishu.cn/document/uAjLw4CM/uYjL24iN/mobile-app)说明对应客户端功能。
- 读取和操作控件使用 Apple 的 [AXUIElement](https://developer.apple.com/documentation/applicationservices/axuielement_h)。飞书官方说明了界面流程，未承诺对外提供稳定的辅助功能控件结构。这里没有接入公开的汇报提交 API。实际支持程度取决于飞书版本和模板。
- 开发环境为同级的 Flowx 源码、Node.js 26、pnpm 及 macOS Swift。运行 `pnpm test`、`pnpm typecheck`、`pnpm check`。有 Chrome 时另可运行 `pnpm test:browser`。自动测试用模拟表单和真实的临时 Flowx 主机，不会发送消息、填写真实草稿或实际提交。真实账号的辅助功能读写与云端结果仍需实机核实。
