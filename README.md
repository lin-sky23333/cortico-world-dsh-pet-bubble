# DSH 桌宠气泡 · Coopanion 扩展

把 DeepSeek Harness（DSH）正在查看、写入、执行和完成的任务动态，送到 Coopanion 桌宠身边，让 Coo 用自己的气泡自然播报。

这个包是 **Coopanion 的 World 扩展**（`cortico-world-dsh-pet-bubble`），配套 DSH 插件 [`dsh-pet-bubble`](https://github.com/lin-sky23333/dsh-pet-bubble) 使用。它不会替桌宠写死气泡文案：扩展只负责在本机安全地接收 DSH 动态并投递事件，由 Coo 决定怎么回应、什么时候用 `pet_say` 冒泡。

> 当前版本：`0.1.1`，已发布到 [npm](https://www.npmjs.com/package/cortico-world-dsh-pet-bubble)。DSH 插件需要 `0.3.0` 或更新版本（支持扩展直连；旧版本仍可走原来的控制台通道，但不会连到这个扩展）。

## 功能

- **接住 DSH 的任务播报**：读取文件、改动/写入文件、跑命令、调用子代理、推进待办……经 DSH 插件汇总后送来这里。
- **让 Coo 自己说**：扩展通过 World 事件 `dsh-pet-bubble.work-update` 投递动态，附带的提示词请 Coo 用一句 12–40 字的气泡回应，不直接往气泡塞固定台词。
- **不用手填地址和密钥**：扩展启动后在 `~/.dsh/pet-bubble/coopanion-world.json` 写入发现信息；DSH 插件自动读取并连到本次 Coopanion 的临时回环端口。
- **本地回环、按次随机令牌**：只在 `127.0.0.1` 的随机端口监听，请求必须携带本次启动随机生成的 256 位令牌。
- **状态页与测试按钮**：在 Coopanion 的扩展页能看到桥接是否在线、收到/送达/失败计数、最近一次动态类型和时间，并可一键发测试气泡。
- **无感回退**：扩展没装、没启用或 Coopanion 没开时，DSH 插件会自动回到原来的控制台通道，不耽误桌宠播报。

## 安装与启用

需要两边都装好，缺一不可：

1. **DSH 侧：安装 `dsh-pet-bubble` 0.3.0+**（在装有 DSH 的终端里）：

   ```bash
   dsh plugin --profile desktop add dsh-pet-bubble
   ```

   Web 宿主把 `desktop` 换成 `web` 即可；也可以从 GitHub 安装：`dsh plugin --profile desktop add github:lin-sky23333/dsh-pet-bubble`。安装后无需手动启动，它会随 DSH 配置自动加载。播报频率可在 **DSH → 设置 → 桌宠气泡** 里调。

2. **Coopanion 侧：安装并启用本扩展**：

   - 在 Coopanion 的扩展页面搜索 **DSH 桌宠气泡** 或 `cortico-world-dsh-pet-bubble`，安装后启用该 World；若提示需要重启，重启一次 Coopanion。这个包已发布到 [npm](https://www.npmjs.com/package/cortico-world-dsh-pet-bubble)，Coopanion 会直接列出它。
   - 贡献者也可以在本地开发时用 Coopanion 的扩展界面填写本地包目录安装，或运行 `pnpm pack` 后安装生成的 `.tgz`。
   - 安装后如果列表里带开关，请确认 **DSH 桌宠气泡** 已启用。新安装的扩展默认关闭，启用后才会打开回环端口并开始接消息。

3. **验证**：打开扩展的「DSH 桌宠气泡」页面，桥接应显示在线；点「发送测试气泡」，计数应加一，桌宠应发来一句回应。之后让 DSH 跑一个普通任务，就能看到进度、文件操作和完成气泡。

> 两边通常需要在同一个系统用户下运行，这样 DSH 插件才能读到 `~/.dsh/pet-bubble/coopanion-world.json`。若你自定义了 DSH 主目录，请让 DSH 进程与 Coopanion 进程都使用同一用户环境；正常安装不需要改任何路径。

## 使用

### 在 Coopanion 里

扩展页显示：

| 项目 | 含义 |
| --- | --- |
| 桥接状态 | 在线：World 已启动并等待 DSH；离线：World 未启用或未启动 |
| 接收 / 送达 / 失败 | 本次 Coopanion 运行以来的计数；失败不保存原文，也不重试 |
| 最近动态 | 最近一次被接受的是进度、完成还是测试，以及本地时间 |
| 发送测试气泡 | 通过同一条桥接链路投递一条测试动态，让 Coo 冒个泡 |

页面只展示状态，不显示令牌或动态正文。令牌保存在上述发现文件里，权限为仅当前用户可读写。

### 在 DSH 里

- **默认每 25 秒最多一条进度**，任务收尾会另发一条完成气泡（与上一条至少间隔 6 秒）；活跃度、进度间隔、是否播报完成都可在 **设置 → 桌宠气泡** 调整。
- DSH 插件 `preferBridge` 默认开启：优先直接发到本扩展；只有本扩展没有监听时才走控制台通道。控制台通道是备用，所以不必二选一。
- 进度汇总不会发送文件内容、写入内容、完整命令、搜索结果、推理过程或工具输出；通常只有动作、经过裁剪的文件名/相对路径、以及简短任务进度（例如“任务完成 2/6”）。

## 工作原理

```text
DSH 会话事件
   │  tool/call · tool/ptc-dispatch-start · todo/write · turn/end
   ▼
dsh-pet-bubble（DSH 插件）
   │  汇总动作、限流、生成给 Coo 的短提示词
   │  POST http://127.0.0.1:<随机端口>/v1/notify
   │  Authorization: Bearer <本次启动令牌>
   ▼
cortico-world-dsh-pet-bubble（本扩展）
   │  校验回环地址、令牌、请求大小与字段
   │  WorldHost.pushEvent(type: dsh-pet-bubble.work-update, trigger: flush)
   ▼
Coopanion / Coo
   │  按 ENV_PROMPT 与事件提示，自行决定措辞
   ▼
pet_say 气泡
```

- **发现文件**：`~/.dsh/pet-bubble/coopanion-world.json`（Windows 为 `C:\Users\<你>\.dsh\pet-bubble\coopanion-world.json`），内容包含 `version`、`worldId`、`url`、`token`、`pid`。每次启动端口和令牌都会变化；停用时扩展只在文件仍属于自己时删除它，不会误删别的实例的文件。
- **接口**：`POST /v1/notify`，只接受 JSON，正文上限 16 KB。字段 `version: 1`、`kind: progress | done | test`、`text`（必填，最多 2000 字符）、`format: text | prompt`。`format: "prompt"` 表示 DSH 已生成完整提示词，扩展只加一行来源标注后原样投递；`text` 则使用扩展内置的通用播报提示。
- **事件**：`dsh-pet-bubble.work-update`，`trigger: 'flush'`，来源为 `dsh-pet-bubble`。这是自动动态，不是主人发出的聊天消息；扩展提示词明确要求 Coo 不要保持沉默、不要复述提示或读文件内容。
- **不替你说话**：扩展从不把动态伪造成主人聊天，也不直接调用 `pet_say`；是否冒泡、用什么语气由 Coo 结合自身状态决定。

## 隐私与安全

- 监听地址固定为 `127.0.0.1`，不暴露到局域网；端口由系统随机分配。
- 每次启动生成 32 字节随机令牌，请求用常量时间比较校验；发现文件权限 0600、目录 0700（POSIX）。
- 扩展不保存动态正文，只保留计数和最近一次的类型/时间；投递失败会返回 `503`，不落盘、不重放。
- DSH 侧不会把大段文件内容或命令发给扩展；具体发什么由 DSH 插件控制，可在其设置中调频率。
- 不要把发现文件发给别人：拿到其中令牌的本机进程可以投递一条提示词，但不能读取文件、执行命令或冒充主人消息。

## 兼容性

| 组件 | 版本 |
| --- | --- |
| Coopanion | 0.2.x（Cortico 扩展 API 6） |
| DSH 插件 `dsh-pet-bubble` | 0.3.0+（扩展直连）；更早版本请升级 |
| Node.js | ≥ 22（使用 Coopanion 自带运行时，无需另装） |

如果扩展被禁用、Coopanion 退出或 DSH 插件读不到发现文件，DSH 会回退到控制台通道；如果 Coopanion 正在运行但桥接返回错误，也会回退，并把失败计数显示在扩展页。

## 开发与验证

```bash
node --test test/*.test.mjs
```

测试覆盖：清单与 `describe.json` 一致性、回环发现文件与令牌随机性、错误路径/方法/鉴权/类型/大小/格式拒绝、事件投递与计数、标准提示词原样转发、webUi 状态与测试按钮、停止清理及不误删他人文件。

扩展清单为 `cortico.kind = "world"`、`api = 6`；`webui/client.js` 是无需构建的 ESM 产物，直接由 Coopanion 加载；`ENV_PROMPT.md` 与 `describe.json` 保持一致。框架层的 `checkDescribe` / `dryMountWorld` 校验结果见发布说明。

## 目录结构

```text
cortico-world-dsh-pet-bubble/
├── src/index.js          # World 本体：回环 HTTP、发现文件、事件投递、状态页 API
├── webui/client.js       # 扩展页（纯 DOM，无框架、无需构建）
├── webui/style.css       # 扩展页样式
├── icon.svg              # 扩展图标
├── ENV_PROMPT.md         # 给 Coo 的环境提示词
├── describe.json         # 事件/提示词声明（供市场与框架校验）
├── test/world.test.mjs   # Node 内置测试
├── package.json
├── CHANGELOG.md
├── LICENSE               # MIT
└── README.md
```

## License

MIT © 2026 lin-sky23333
