# Claude Code 提示词：1:1 复刻 Google Antigravity 官方 GUI — AgyUI（专供本地 `agy` CLI 用户态）

> 将本文件全文（或直接让 Claude Code 读取本文件）发给 Claude Code，即可在本仓库 `/Users/winbeau/Developer/tools/agy-ui` 中**只改造前端 `apps/web/`**，打造 1:1 还原 Google Antigravity 官方桌面端体验的专属客户端 **AgyUI**。

---

## 给 Claude Code 的完整指令

请你阅读当前仓库 `/Users/winbeau/Developer/tools/agy-ui` 的结构，并在**尽量不改动 Rust 后端核心逻辑的前提下**，将 `apps/web/` 彻底重构/临摹为 **1:1 复刻 Google Antigravity 官方桌面端（Antigravity App 2.x）的视觉设计、信息架构与交互体验** 的专属 `agy` CLI 客户端 **AgyUI**。

### 0. 核心前提与不可违背约束

1. **只服务 `agy` CLI 用户态，完全免登录，绝不污染桌面版 `Antigravity.app`**：
   - 后端已通过官方 `agy acp` 协议自动继承本机 `agy` CLI 的 OAuth 登录态（`~/.gemini/antigravity-cli/`），**严禁增加任何额外账号登录墙或第三方代理**。
   - 后端默认只扫描 `~/.gemini/antigravity-cli/`（`StoreKind::Cli`），已与桌面版 `~/.gemini/antigravity/` 彻底隔离（仅当 `AGY_UI_INCLUDE_ANTIGRAVITY_DESKTOP=1` 才读桌面端）。
   - 界面默认聚焦 **Antigravity (`agy`)**，隐藏/弱化其他 20+ 无关 Agent 的视觉噪音（可在设置里折叠保留或隐藏，新建对话默认直接用 `antigravity`）。
2. **品牌标识与图标资产（已内置，直接使用）**：
   - 品牌名：**`AgyUI`**（`apps/desktop/src-tauri/tauri.conf.json` 已改为 `productName: "AgyUI"` / `identifier: "dev.winbeau.agy-ui"`，`apps/web/index.html` 与 `manifest.webmanifest` 已同步改为 `AgyUI`）
   - 6×5 像素风官方 Antigravity CLI Logo 资产全部放在 `assets/agy-pixel-logo/`，并已同步替换到 `apps/web/public/`、`apps/desktop/src-tauri/icons/` 以及 `apps/web/src/components/VerreMark.tsx`：
     - 透明底矢量像素 Logo：`assets/agy-pixel-logo/agy-pixel-logo.svg`
     - 圆角暗底 App 图标 SVG：`assets/agy-pixel-logo/agy-pixel-app-icon.svg`
     - 1024px PNG / macOS `.icns`：`assets/agy-pixel-logo/agy-pixel-1024.png`、`assets/agy-pixel-logo/agy-pixel.icns`
     - 原图参考：`assets/agy-pixel-logo/source-reference.png`
     - 精确像素色板（背景 `#1F232B`）：Row0 `#F1912D` `#F07236`；Row1 `#9DC244` `#E2993D` `#F67933` `#EF5342`；Row2 `#7BC250` `#5BA88F` `#746FC3` `#985CA7`；Row3 `#61C27D` `#497FE9`；Row4 `#67B9F3` `#64B5F6` `#3783F9` `#3C85FB`。
3. **本机 Cargo 构建约束（若需编译/检查 Rust）**：
   - 必须单进程限并发：`nice -n 10 env CARGO_BUILD_JOBS=4 cargo <cmd> -j 4`。
   - 绝不同时启动多个 `cargo` 进程。

---

### 1. 后端已就绪的完整能力清单（直接调用即可，无需重写后端）

前端统一通过 `apps/web/src/api/protocol.ts`（WebSocket JSON-RPC `/api/ws` + `ts-rs` 自动生成的强类型绑定 `apps/web/src/api/bindings/`）与 Rust 后端通信：

#### A. 核心对话、流式输出、审批、Fork 与配额（已就绪）
- **会话管理**：`threads.list`、`threads.active`、`threads.open`、`threads.close`、`threads.items`、`threads.item`、`threads.find`、`threads.start`、`threads.send`（支持运行中 mid-turn steering 纠偏）、`threads.interrupt`、`threads.fork`（支持整会话 Fork 及按消息节点 Fork）、`threads.delete`（自动调 `agy conversations clean --yes`）、`threads.update`、`threads.raw`、`search.threads`（中英文全文检索）。
- **模型 / 思考等级 / 权限模式**：`agents.options`、`threads.setOption`（自动暴露 `model`、`thought_level`、`mode` 含 Antigravity Turbo 模式）。
- **权限审批 / 追问卡片**：`threads.respond`（Allow / Deny / 交互式问答选项）。
- **配额监控**：`agents.list` 返回的 `AgentInfo.rateLimits`（后端自动通过 `agy usage --json` 刷新 5h / Weekly 配额）。
- **项目与工作区**：`projects.list`、`projects.add`、`projects.remove`、`projects.update`、`fs.list`、`fs.find`、`workspace.gitStatus`、`workspace.gitDiff`、`workspace.readFile`、`workspace.worktrees`、`workspace.openExternal`。
- **子代理关联**：后端 `verre-store-antigravity` 已解析 `invoke_subagent` / `define_subagent` / `manage_subagents` / `send_message` 与 `ThreadParent` 父子会话链接。

#### B. `/btw` 侧边快问面板后端（已为 Antigravity `agy acp` 完整打通）
- 后端 `crates/verre-agent-acp` 已为 `Antigravity` 开启 `capabilities.sideQuestion = true` 和 `capabilities.sideQuestionHistory = true`。
- **底层机制**：调用 `threads.sideQuestion` 时，后端通过 `agy acp` 的 `session/fork` 创建无干扰只读分支，带上此前侧边栏问答上下文，在**不中断主会话、不污染主对话记录**的情况下返回回答，完成后自动 `session/close` + `agy conversations clean --yes` 清理临时分支，不留垃圾历史。
- **RPC 接口**：
  - `threads.sideQuestion({ threadId, question }) -> { answer }`
  - `threads.clearSideAnswers({ threadId }) -> {}`
  - 实时事件：`thread.event` 中的 `side_answers`（自动持久化，重新打开对话仍保留）。
- **前端要求**：参考官方 Antigravity App 的 **Side Question (`/btw`) 侧边栏 Tab**——支持在主输入框直接键入 `/btw <问题>` 触发，也支持直接在右侧 Side Question 面板里持续追问、折叠/展开工具与回答、一键复制或清空。

#### C. 原生 **Swarm 看板与消息板**后端（已新增，直接读 `~/.gemini/antigravity-cli/brain/<id>/.system_generated/swarm/`）
- **RPC 接口**（均已在 `apps/web/src/api/protocol.ts` 和 `apps/web/src/api/bindings/Swarm*.ts` 强类型导出）：
  - `swarm.list({}) -> SwarmListResult`: 列出本机所有 Swarm 会话（`sessionId`, `swarmId`, `title`, `goal`, `backend`, `createdAt`, `updatedAt`, `memberCount`, `activeCount`, `messageCount`, `lastSeq`），按最近活跃排序。
  - `swarm.get({ sessionId, afterSeq?, limit? }) -> SwarmSnapshot`: 读取完整 Swarm 看板状态（`sessionId` 兼容传裸 UUID 或 `antigravity:<uuid>`）：
    - `exists`, `title`, `swarmId`, `backend`, `createdAt`, `updatedAt`
    - `goal` + `groups: SwarmPlanGroup[]`（`name`, `status`, `owner`, `detail`）+ `rawPlan`（兼容 `groups` / `threads` 两种官方结构）
    - `members: SwarmMember[]`（`name`, `conversationId`, `role`, `phase`, `desiredState`, `model`, `desiredModel`, `appliedModel`, `workspaceMode`, `wakeMode`, `waitSince`, `lastReadSeq`, `killed`；coordinator 自动置顶）
    - `messages: SwarmMessage[]`（`seq`, `agent`, `text`, `time`, `kind`, `requestId`, `mentions[]` 已自动提取 `@name`）
    - `artifacts: SwarmArtifact[]`（`name`, `relPath`, `kind: "markdown" | "image" | "json"`, `sizeBytes`, `updatedAt`）
  - `swarm.readArtifact({ sessionId, relPath }) -> SwarmArtifactResult`: 安全读取 `brain/<sessionId>/` 下的 Markdown 文档（`text`）或截图图片（`base64` + `mime`）。
  - `swarm.watch({ sessionId }) -> {}`: 开启实时监听（传 `null` 停止监听）；磁盘上 `board.jsonl` / `members.json` / `plan.json` 一旦变化，后端立即通过 WebSocket 推送：
    - 实时事件：`{ event: "swarm.updated", data: { sessionId, lastSeq, updatedAt } }`（前端收到后用 `swarm.get({ sessionId, afterSeq })` 增量拉取或刷新状态）。

---

### 2. 1:1 复刻 Google Antigravity 官方 GUI 的视觉与布局规范

请严格按照 **Google Antigravity App 2.x（Light & Dark 双主题，默认跟随系统，质感参考 Google Material 3 + 现代 macOS 极简工程美学）** 打造整体 UI，彻底消除当前默认皮肤的简陋感：

#### 视觉设计语言（高还原度关键）
- **配色与表面层次**：
  - 浅色主题：纯白主画布 `#FFFFFF`、柔和浅灰侧栏 `#F7F8FA` / `#F3F4F6`、极细 1px 边框 `#E5E7EB`、高对比墨黑正文 `#111827`、次级灰 `#6B7280`、Google 蓝主强调 `#1A73E8` / `#2563EB`。
  - 深色主题：深炭黑主画布 `#13151A`、侧栏 `#181B22`、卡片 `#1E222B`、1px 低对比边框 `rgba(255,255,255,0.08)`、柔和白字 `#E8EAED`、次级灰 `#9AA0A6`、亮蓝主强调 `#60A5FA`。
- **排版与留白**：
  - 正文使用 `Inter` / 系统无衬线字体，代码与工具命令使用 `JetBrains Mono` / `SF Mono` 等宽字体。
  - 对话区采用居中阅读列（默认最大宽度 `820px`，支持宽屏切换），用户消息采用圆角气泡/柔和底色卡片，Agent 回复采用干净无框排版 + 精致 Markdown 渲染（表格、任务列表、代码高亮 + 一键复制、KaTeX 数学公式、GitHub 风格 Alert 块）。
- **macOS 原生窗口质感**：
  - 顶部保留原生交通灯留白与简洁标题栏（当前项目名、分支、会话标题、右栏切换按钮、模型配额胶囊）。

#### 三栏核心信息架构（完全对齐 Antigravity App 2.x）

1. **左侧导航栏（可折叠，宽度约 `260px`）**：
   - 顶部：**AgyUI** 像素风 Logo（`VerreMark`）+ **New Conversation** 主按钮（快捷键 `Cmd+N`）+ 全局搜索入口（`Cmd+K`）。
   - **Swarms 快捷入口 / 分区**：展示 `swarm.list` 中的活跃与历史 Swarm（带活跃 worker 数量绿点徽章），点击直接打开该 Swarm 会话并自动展开右侧 **Swarm 看板**！
   - **Projects / Workspaces 分组树**：按项目折叠展示全部 `agy` CLI 会话；支持状态点（运行中呼吸蓝点、待审批琥珀色角标、已完成未读圆点）、右键菜单（重命名、Fork、删除、在终端 `agy -r <id>` 续聊）、展开子代理树（`ThreadParent`）。
   - 底部固定区：实时 **Model Quota** 进度条（5h / Weekly，来自 `agents.list` 的 `agy usage --json` 数据）+ 主题切换 + Settings 入口。

2. **中间主对话画布（Chat Canvas）**：
   - **思考过程（Thinking / Reasoning）**：默认精致可折叠条（`Thought for Xs` + 展开查看完整推理流），生成中带平滑微光动画。
   - **工具调用分组与卡片（Tool Calls）**：连续读文件/搜索自动折叠成简洁摘要组（如 `Explored 4 files · Ran 2 commands`），点击可展开每一步输入/输出；文件编辑直接内联彩色 diff 预览；终端命令展示标准输出与退出码。
   - **行内权限审批卡片 & 提问卡片**：遇到需审批的工具调用或提问时，在底部以高辨识度卡片呈现 Allow / Deny / 选项按钮，支持快捷键。
   - **底部 Composer 输入框**：
     - 圆角悬浮输入卡片，支持拖拽/粘贴图片与文件缩略图。
     - 输入 `/` 弹出斜杠命令菜单（包含 `/btw` 直接路由到侧边快问面板、`/fork`、`/plan`、`/swarm` 等）。
     - 输入 `@` 弹出上下文引用菜单（文件、目录、历史会话）。
     - 输入框左下角：简洁的 **Model Picker**（如 `Gemini Neon` / `Helium` 等）、**Thinking Level**（Low / Medium / High / Extra）、**Mode**（Default / Accept Edits / Auto / Plan / Turbo）。
     - 运行中发送消息支持直接 **Steer（纠偏）** 或排队，右侧提供清晰的 **Stop** 按钮。

3. **右侧辅助面板（Auxiliary Side Panel，可拖拽宽窄、可折叠，多标签页切换）**：
   必须完整包含以下 5 个核心标签页（对齐官方 Antigravity App 的 Auxiliary Pane）：
   - **Tab 1: Swarm（Swarm 看板）** —— 本项目最关键亮点：
     - 调用 `swarm.get` + `swarm.watch` + 监听 `swarm.updated` 实现**零延迟实时刷新**。
     - 顶部 **Overview 卡片**：Swarm 标题、Goal 目标描述、进度分组列表（`groups`：名称、Owner、状态徽章 `done` / `in_progress` / `pending`、detail 摘要）。
     - **Roster 成员栏**：Coordinator 与全部 Workers 列表卡片，显示名称、角色、当前模型、状态胶囊（`working` / `waiting` / `stopped` / `killed`）、`workspace_mode`；点击任意 Worker 的 `conversationId` 可直接跳转查看该 Worker 的独立对话线程！
     - **Board 实时消息板**：按 `seq` 展示 `board.jsonl` 团队讨论流，高亮 `@mention` 标签、支持按成员/关键词过滤、支持 Markdown 与代码块渲染，带自动滚动到底部按钮。
   - **Tab 2: Side Question (`/btw`)**：
     - 完整复刻官方 Antigravity 的 **Side Question** 侧边栏体验。
     - 顶部展示当前关联主对话，独立展示全部 `/btw` 问答流（Markdown 渲染、加载中骨架/微光动画），底部带独立输入框支持连续追问（调用 `threads.sideQuestion`），右上角提供清空记录（`threads.clearSideAnswers`）与一键复制按钮。
     - 在主对话输入 `/btw <内容>` 回车时，自动打开并聚焦本标签页发起问答，**不打断主对话执行**。
   - **Tab 3: Review / Diff（变更审查）**：
     - 基于 `workspace.gitStatus` 和 `workspace.gitDiff` 展示已修改文件树 + 清晰的 Unified / Side-by-Side 语法高亮 Diff。
   - **Tab 4: Artifacts（产物与截图）**：
     - 基于 `swarm.get` 返回的 `artifacts` + `swarm.readArtifact` 展示 `brain/<sessionId>/` 下的 Markdown 文档（实施计划、Walkthrough、报告）和截图画廊（支持点击放大灯箱预览）。
   - **Tab 5: Files / Raw（文件树与原始协议日志）**：
     - 保留工作区文件浏览与只读预览，以及可折叠的 Raw Wire Log 排障视图。

---

### 3. 本地开发、联调与打包验证命令

- **前端开发（Mock 模式快速调 UI）**：
  ```bash
  cd /Users/winbeau/Developer/tools/agy-ui/apps/web
  pnpm install
  pnpm dev:mock
  ```
- **真实后端 + 前端联调（自动直连本机 `agy acp` 与 `~/.gemini/antigravity-cli/`）**：
  ```bash
  # 终端 1：启动 Rust 后端（严格限制并发 -j 4）
  cd /Users/winbeau/Developer/tools/agy-ui
  nice -n 10 env CARGO_BUILD_JOBS=4 cargo run -j 4 -p verre-cli --features acp,antigravity-store -- serve --port 4410

  # 终端 2：启动 Vite 前端代理到后端
  cd /Users/winbeau/Developer/tools/agy-ui/apps/web
  pnpm dev
  ```
- **前端类型检查与构建**：
  ```bash
  cd /Users/winbeau/Developer/tools/agy-ui/apps/web
  pnpm typecheck && pnpm build
  ```
- **重新导出 Rust -> TypeScript 绑定（仅在修改 `crates/verre-proto` 后需要）**：
  ```bash
  cd /Users/winbeau/Developer/tools/agy-ui
  nice -n 10 env CARGO_BUILD_JOBS=4 TS_RS_EXPORT_DIR="$PWD/apps/web/src/api/bindings" cargo test -j 4 -p verre-proto -- --test-threads=4
  ```
- **macOS 桌面 App 打包（`apps/desktop/src-tauri/` 已配置好 `productName: "AgyUI"`、`identifier: "dev.winbeau.agy-ui"` 及像素风 `icon.icns`）**：
  使用 Tauri 构建即可直接生成带像素风图标的原生 `AgyUI.app` 放上 Dock。

---

### 4. 交付验收标准（请 Claude Code 逐项自检）

1. 打开应用默认直接显示本机 `~/.gemini/antigravity-cli/` 的历史对话（**不包含**桌面版 `~/.gemini/antigravity/`），无需登录即可续聊与新建对话。
2. 左侧边栏能列出本机真实的 Swarm 会话（如已有 6 个历史 Swarm），点开后右侧 **Swarm** 面板完整渲染 Overview（Goal + Groups）、Roster（Members + 模型 + 状态 + 点击跳子线程）和 Board（`board.jsonl` 实时消息流 + `@mention` 高亮），并在 Swarm 更新时自动增量刷新。
3. 在任意活跃 Antigravity 对话中输入 `/btw <问题>` 或在右侧 **Side Question** 面板提问时，调用 `threads.sideQuestion` 正常返回基于当前上下文的回答，且主对话不被中断、不污染主对话记录、不残留临时 Fork 会话。
4. 右侧 **Artifacts** 面板能预览 `brain/<sessionId>/` 下的 Markdown 文档和图片；**Review** 面板能正常浏览 Git Diff。
5. 全局视觉、配色、间距、动画、暗/亮双主题达到与 Google Antigravity App 高度一致的完成度，所有像素风 Logo 与应用图标清晰锐利；`pnpm typecheck && pnpm build` 零报错通过。
