# TMM

在 **插件 → 插件市场** 安装 TMM，打开 **Apps → 即时通讯 → TMM**，选择生产或开发环境，用 TMM 手机端扫码。插件内含 Apple 芯片 Mac 所需的原生模块，无需安装其他插件或 SDK。连接后从侧栏查看账号、环境、本机会话数量和数据目录。

- **发送消息**（`tmm.send`）按名称选择群聊或单聊，发送文字、PNG 或 JPEG 图片，也可以选择要 @ 的成员。图片路径须为主机绝对路径。
- **发送卡片**（`tmm.card`）发送带标题的 HTML 卡片，可添加最多四个操作按钮。正文变量按文本转义，按钮有效期为 24 小时。
- **收取消息**（`tmm.receive`）等待新消息，可按会话、发送人、包含文字筛选。在「关联发送」选上游消息或卡片，等待引用回复、指定按钮或任意按钮。按钮文字可用 `{{prev.label}}` 读取。

发送成功后流程继续，等待由收取节点负责。重启会恢复等待，过期的按钮不会自动通过。断开连接将停用关联工作流的自动触发，重新绑定后可手动开启。

Apps 在主机加密保存授权。SDK 在主机数据目录的 `tmm/` 下按环境、账号和设备保存登录和消息缓存，断开后保留缓存。运行历史中会记录匹配的消息内容。请妥善保护数据目录。

## 维护

- 在同级 Flowx 仓库安装依赖后，从 Flowx 根目录运行 `node --test ../flowx-marketplace/flowx-tmm/tests/*.test.ts`。登录和消息测试使用模拟服务。Apple 芯片 Mac 还会验证随包的真实 SDK 能否加载。
- 更新 JS 依赖时，在 Flowx 根目录执行 `npm install --prefix .tmp/tmm-deps --ignore-scripts parse5@8.1.1 qrcode-generator@2.0.4 entities@9.0.0` 和 `node ../flowx-marketplace/flowx-tmm/scripts/build-vendor.mjs .tmp/tmm-deps`，同步更新 `vendor/` 的许可证。生成模块还包含 Flowx SDK 的节点和模板函数及 Zod。
- 更新原生模块时，在与市场仓库同级的 `imsdk-v3/rust/crates/im-ffi-node` 准备构建依赖。设置桌面版使用的 `APPLE_SIGNING_IDENTITY` 后从插件目录运行 `node scripts/build-native.mjs`，也可传入已经签名的 `im-ffi-node.darwin-arm64.node` 路径。脚本验证签名和 SDK 入口，再用 Brotli 压缩。插件首次扫码或恢复会话时在当前版本快照中解压加载并移除临时文件。
