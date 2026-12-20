# Changelog

## 0.1.1

- 正式发布到 npm，并在 README 中补充从 npm 安装 DSH 插件与 Coopanion 扩展的说明。
- 功能与 `0.1.0` 相同。

## 0.1.0

- 首个公开版本：新增 `dsh-pet-bubble` Coopanion World 扩展。
- 仅监听 `127.0.0.1` 临时端口，用一次性随机令牌认证 DSH 插件，并通过 `~/.dsh/pet-bubble/coopanion-world.json` 自动发现。
- 把 DSH 的进度、完成和测试动态交给 Coo，由桌宠用自己的 `pet_say` 气泡播报。
- 提供扩展设置页：查看桥接状态和接收计数、一键发送测试气泡。
