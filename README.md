# Flowx 插件市场

[Flowx](https://github.com/wwog/flowx) 从本仓库 `main` 分支根目录读取 [index.jsonl](index.jsonl)。每行登记一个插件，插件目录以 `plugin.json` 的 `name` 命名。

- [城市天气](flowx-city-weather)
- [RSS 订阅器](flowx-rss)
- [Telegram](flowx-telegram)
- [Astra 开屏动画](flowx-astra)
- [软件包管理](flowx-package-viewer)
- [Figma 设计导出](flowx-app-figma) 由 [manson12138](https://github.com/manson12138) 通过 [Flowx PR #1](https://github.com/wwog/flowx/pull/1) 投稿，原投稿人 ID 为 `128805886`。

## 投稿和升级

在 Flowx 的 **插件 → 插件市场 → 提交插件** 中选择源码，连接 GitHub 并确认将公开的文件。Flowx 会向本仓库提交 PR。在 **我的投稿** 里查看审核意见并更新原 PR。维护者审核合并后，刷新市场即可看到新版本。

- 新插件只能新增同名目录并在索引末尾追加一行。`maintainers` 只填首次投稿人的 GitHub 数字 ID。
- 升级须使用首次投稿的 GitHub 账号，提高版本号，保留全部既有文件，只能新增或修改本插件目录内的文件，并更新对应索引行。禁止改变文件权限、投稿人、推荐文案及其他条目。
- 每个 PR 限一个插件。手工投稿也须从本人 Fork 提交并自己推送。请勿提交密钥或运行数据。
- 仓库所有者可直接推送到 `main`，同时更新插件目录和索引。请保留已有插件的作者 ID。

[PR 检查](.github/workflows/marketplace.yml) 使用基准分支检查器和指定提交的 Flowx 校验代码，读取 Git 对象检查变更。合并前仍需人工审核代码、依赖和权限。

## 本地测试

安装 Node.js 26 或更高版本以及 pnpm。将 `flowx` 和 `flowx-marketplace` 克隆到同一父目录，在本仓库运行以下命令。测试包含本仓库的投稿检查和各插件目录内的专属测试。

```sh
pnpm --dir ../flowx install --frozen-lockfile --ignore-scripts
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
```
