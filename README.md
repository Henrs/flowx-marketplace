# Flowx 插件市场

[Flowx](https://github.com/wwog/flowx) 从本仓库 `main` 分支根目录读取 [index.jsonl](index.jsonl)。每行登记一个插件，插件目录以 `plugin.json` 的 `name` 命名。

| 插件 | GitHub 所有者 |
| --- | --- |
| [城市天气](flowx-city-weather) | [@wwog](https://github.com/wwog) |
| [RSS 订阅器](flowx-rss) | [@wwog](https://github.com/wwog) |
| [TMM](flowx-tmm) | [@wwog](https://github.com/wwog) |
| [Telegram](flowx-telegram) | [@wwog](https://github.com/wwog) |
| [Astra 开屏动画](flowx-astra) | [@wwog](https://github.com/wwog) |
| [软件包管理](flowx-package-viewer) | [@wwog](https://github.com/wwog) |
| [Figma 设计助手](flowx-app-figma)（[原投稿](https://github.com/wwog/flowx/pull/1)） | [@manson12138](https://github.com/manson12138) |

## 主机平台

在 `plugin.json` 顶层填写 `platforms` 数组。省略表示全部支持。可选 `macos`、`windows`、`linux`，每项可加 `-arm64` 或 `-x64` 限定架构。例如 TMM 只打包了 Apple 芯片的 Mac 模块，声明 `"platforms": ["macos-arm64"]`。运行主机决定能否安装。可在 Flowx 上架表单多选，留空会从投稿副本移除声明。

## 投稿和升级

**手动更新只需维护插件目录。** 在 `<插件名>/plugin.json` 顶层维护 `name`、`version`、`description` 和可选的 `platforms`。市场专用信息写在同一清单的 `marketplace` 中。以下是[城市天气](flowx-city-weather/plugin.json)的清单片段。

```json
{
  "marketplace": {
    "title": "城市天气",
    "image": "icon.svg",
    "types": ["功能增强", "工作流节点"],
    "banner": "查看未来七天的天气，让工作流在下雨前提醒你带伞。",
    "maintainers": [52596552],
    "owner": "wwog"
  }
}
```

- 展示名 `title` 和顶层简介 `description` 必填。`types` 是可选的分类数组。`image` 是可选的插件目录内相对路径，图片最多 256 KiB。
- `maintainers` 只包含首次投稿人的 GitHub 数字 ID，`owner` 是同一账号的当前用户名，不含 `@`。推荐语 `banner` 由仓库所有者管理，投稿人不能新增、修改或删除。
- `listings/<插件名>.json` 和 `index.jsonl` 由 [GitHub Actions](.github/workflows/publish-index.yml) 在推送到 `main` 后统一生成。所有投稿、升级和下架 PR 都禁止修改这两种文件。CI 保留原展示顺序，清理下架条目，遇到并发推送会重新读取最新主分支。发布失败时可在 Actions 手动重跑 Publish marketplace index。

在 Flowx 的 **插件 → 插件市场 → 上架插件** 中选择源码，连接 GitHub 并确认将公开的文件。表单从清单预填展示信息，自动填写署名，并把更改写入投稿副本的 `plugin.json`。本地文件保持不变，更新说明只出现在 PR 中。可在 **我的投稿** 查看审核意见并更新原 PR。仓库所有者可在 **插件市场 → 审核 PR** 检查差异、请 AI 辅助审核并提交意见。合并后等 GitHub Actions 发布索引，刷新市场即可看到新版本。

- 新插件只能新增一个与清单名称相同的目录。升级须使用首次投稿的 GitHub 账号，提高版本，保留已有文件和权限，只能新增或修改本插件目录内的文件。
- 每个 PR 限一个插件，最多 4000 个文件、32 MiB 原始内容。手工投稿也须从本人 Fork 提交并自己推送。请勿提交密钥或运行数据。
- 仓库所有者可直接推送到 `main`。请保留原作者 ID，账号改名后同步更新 `marketplace.owner`。

[PR 检查](.github/workflows/marketplace.yml) 使用基准分支检查器和指定提交的 Flowx 校验代码，读取 Git 对象检查变更。校验任务在固定的 Flowx 提交上应用来自市场基准分支的 [32 MiB 和平台校验补丁](.github/flowx-validator.patch)。升级到已包含这两项功能的 Flowx 提交时，同时移除补丁和应用步骤。合并前仍需人工审核代码、依赖和权限。

## 申请下架

1. 在 **插件 → 插件市场 → 我的投稿** 连接首次投稿时的 GitHub 账号。点 **申请下架**，选择插件并核对当前版本。可以在新电脑上申请，无需安装插件。若同名插件有待处理的 PR，先处理原申请。
2. 选择停止维护、功能迁移、安全风险、版权或合规、其他中的一项，说明具体事实、用户影响和可用的替代方案。至少写 10 个文字或数字，其中至少 4 个不同，全文最多 500 字。内容会公开，请勿包含凭据、个人隐私或未公开的漏洞细节。
3. 点 **预览下架申请**，核对账号、版本、说明和删除清单，勾选确认后提交 PR。可在 **我的投稿** 修改申请并更新同一个 PR。
4. 仓库所有者判断理由是否充分、是否需要补充迁移说明，再决定合并或关闭。合并后，默认市场移除插件目录，Actions 随后清理独立条目并更新总索引。关闭未合并的 PR 不会下架插件。已安装的本地副本与数据不受影响，历史提交仍可查看。

每个下架 PR 只处理一个插件，并保留 `.delisted/<插件名>.json` 作为公开记录，包含名称、版本、原投稿人的 GitHub 数字 ID、原目录的 Git 对象 ID、类别和说明。不得修改其他文件。只有原投稿人能用原名提交更高版本重新上架。

## 本地测试

安装 Node.js 26 或更高版本以及 pnpm。将 `flowx` 和 `flowx-marketplace` 克隆到同一父目录，在本仓库运行以下命令。测试包含本仓库的投稿检查和各插件目录内的专属测试。

```sh
pnpm --dir ../flowx install --frozen-lockfile --ignore-scripts
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
```
