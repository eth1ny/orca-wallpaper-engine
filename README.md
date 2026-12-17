<div align="center">

<h1>Orca Wallpaper Engine</h1>

<p>
  <strong>让本机动态壁纸与液态磨砂玻璃质感融入 Orca 桌面客户端</strong>
</p>

<p>
  <a href="README.en.md"><img src="https://img.shields.io/badge/lang-English-38bdf8?style=for-the-badge&labelColor=0f172a" alt="English README" height="24" /></a>
  <a href="engine/LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge&labelColor=0f172a" alt="License: MIT" height="24" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.12.0-0ea5e9?style=for-the-badge&logo=node.js&logoColor=white&labelColor=0f172a" alt="Node.js >= 22.12" height="24" />
  <a href="https://github.com/elysia395/dsh-wallpaper-engine"><img src="https://img.shields.io/badge/Adapted%20from-dsh--wallpaper--engine-ec4899?style=for-the-badge&logo=github&labelColor=0f172a" alt="Upstream: dsh-wallpaper-engine" height="24" /></a>
</p>

<p>
  <a href="#效果展示">效果展示</a> ·
  <a href="#核心特性">核心特性</a> ·
  <a href="#支持格式">支持格式</a> ·
  <a href="#快速安装">快速安装</a> ·
  <a href="#诊断与卸载">诊断与卸载</a> ·
  <a href="#目录结构与原理">架构原理</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="#来源与致谢">来源与致谢</a>
</p>

</div>

> [!NOTE]
> **项目说明**：`orca-wallpaper-engine` 是面向 Orca 桌面端的非官方壁纸与液态玻璃扩展，基于 [`elysia395/dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine) 1.5.4 移植，实时 Scene 场景由 [`oneincase/webwallgl`](https://github.com/oneincase/webwallgl) 驱动，宿主分层适配参考 [`mugonk/antigravity-wallpaper-engine`](https://github.com/mugonk/antigravity-wallpaper-engine)。

---

## 效果展示

<div align="center">
  <img src="docs/preview.png" alt="Orca Wallpaper Engine 实机截图" width="100%" />
  <p><sub>全屏动态壁纸透出主工作区（对话 / 终端 / 编辑器）、左侧磨砂导航栏、悬浮玻璃输入胶囊与右侧停靠壁纸库抽屉</sub></p>
</div>

---

## 核心特性

- **三层透出与液态玻璃分层**
  - **底层壁纸画布（`z-index: -2`）**：铺满整个视口，支持图片、视频、WebGL 实时场景与网页壁纸，不干扰宿主 Flex/Grid 排版。
  - **中层全透明工作区**：对话流、终端（含浅色主题自适应透出）与编辑器背景统一透明化，并在 `#root` 保留一层轻对比度底纱，确保亮色/暗色壁纸下文字均清晰可读。
  - **顶层局部磨砂与原生标题栏融合**：左侧导航栏与底部输入胶囊独立承载 `backdrop-filter` 磨砂效果；Windows 下自动将原生窗口控制栏（最小化/最大化/关闭）同步为透明底色与浅色图标。
- **右侧停靠壁纸库侧边栏**
  - 点击顶部偏右的[银白流体曲线图标](runtime/orca.svg)（可沿顶部水平拖动并自动记忆位置，聚焦后支持 `←` / `→` 微调与 `Home` 复位），或按 `Ctrl+Alt+S` / `Ctrl+Alt+W`（macOS 为 `Cmd+Option+S` / `Cmd+Option+W`）即可从右侧滑出壁纸库侧边栏，不遮挡中间工作区，按 `Esc` 或再次点击图标即可收起。
- **自动扫描 Steam 创意工坊与多盘符**
  - 打开侧边栏时自动通过注册表与 `libraryfolders.vdf` 扫描全部 Steam 库盘符下的 Wallpaper Engine 内容（仅建立索引，选中后即时应用），也支持在界面中手动指定 `assets` 目录。
- **无 Wallpaper Engine 也可使用**
  - 内置本地上传与自动轮播：支持上传本地图片与视频、创建轮播播放列表、配置轮播顺序与间隔，在 Orca 运行期间平滑切换。
- **八大增强子包**
  - 启用 `glass`（液态玻璃）、`parallax`（视差）、`seasonal`（季节特效）、`fx`（屏幕滤镜）、`fonts`（字体与字号）、`mascot-avatar`（头像挂件）、`composer-mascots`（输入框萌宠）与 `media-bridge`（媒体桥接）。
- **本地隐私与零 Agent 干扰**
  - 所有配置、上传文件与缓存均保存在本机 `~/.orca-wallpaper-engine/`（可通过 `ORCA_WE_DATA_DIR` 重定向）。壁纸功能不向 Agent 注入提示词，也不调用语言模型。

---

## 支持格式

| 壁纸类型 | 渲染方式 | 说明 |
| :--- | :--- | :--- |
| **Scene（场景）** | 内置 `webwallgl` WebGL 实时渲染 | 通过私有 `MessageChannel` 跨源同步帧率与控制指令，支持帧率上限、抗锯齿与鼠标交互，失败时自动降级为静态帧 |
| **Web（网页）** | 本地沙箱 `iframe` + WE API 兼容层 | 独立 Loopback 端口隔离执行，支持交互式网页壁纸与自定义属性调节 |
| **Video（视频）** | 原生视频解码与 Range 流式播放 | 支持静音/音量控制、窗口隐藏或切出时自动暂停省电 |
| **Picture（图片 / 幻灯片）** | 本地直读与定时交叉淡入切换 | 支持自定义轮播顺序与切换间隔 |
| **自定义上传** | 本地上传图片 / 视频 | 默认保存于 `~/.orca-wallpaper-engine/uploads/`，支持自定义存储目录 |
| **Application（应用）** | 不支持 | 依赖外部可执行程序的应用型壁纸在扫描与轮播时自动跳过 |

---

## 快速安装

### 前置条件

- **Node.js**：`>= 22.12.0` 与 `npm`
- **宿主客户端**：已安装 Orca 桌面端（Windows、macOS、Linux 共用同一套源码与安装脚本）
- **可选**：Steam 版 Wallpaper Engine（仅用于自动扫描创意工坊壁纸；无 Steam 也可使用本地上传与轮播）

### 安装步骤

1. 克隆仓库并完全退出 Orca（包括系统托盘进程）。
2. 在项目根目录执行安装脚本：

```sh
git clone https://github.com/eth1ny/orca-wallpaper-engine.git
cd orca-wallpaper-engine
node scripts/install.mjs
```

安装脚本会自动检查 Node 版本与 Orca 安装位置、安装依赖、打包渲染层产物，并将加载入口写入 Orca 的 `resources/app.asar`（从当前项目目录加载，请勿删除或移动项目目录）。

如需指定自定义的 `app.asar` 路径，可传入 `--target` 或设置环境变量 `ORCA_APP_ASAR`：

```sh
node scripts/install.mjs --target "/path/to/app.asar"
```

> [!IMPORTANT]
> 请仅在允许修改的客户端安装上使用。已签名的 macOS 应用、只读目录或受系统完整性保护的安装可能无法写入 `app.asar`。目前完整桌面端界面与宿主交互已在 Windows 实机验证；macOS 与 Linux 主要覆盖了路径探测与模拟安装检查，真实窗口布局仍需实机确认。

### 更新扩展

拉取新代码后，在项目根目录执行构建并完全重启 Orca 即可：

```sh
npm run build
```

---

## 诊断与卸载

### 常用命令

| 命令 | 说明 |
| :--- | :--- |
| `npm run status` | 检查 `app.asar` 注入状态、本机服务心跳与运行端口 |
| `npm run build` | 重新打包 `runtime/renderer.bundle.js` 与客户端模块 |
| `npm run verify` | 运行全量自检（安装测试、服务端路由/CORS、跨源场景心跳、UI 透明回归、无 Steam 上传轮播） |
| `npm run unpatch` | 完全退出 Orca 后执行，安全移除扩展入口并按条件恢复原始备份 |

### 环境变量

| 变量 | 说明 |
| :--- | :--- |
| `ORCA_WE_DISABLE=1` | 启动 Orca 前设置，可临时禁用本扩展而不卸载 |
| `ORCA_WE_DATA_DIR` | 自定义配置、上传壁纸与缓存的数据根目录（默认 `~/.orca-wallpaper-engine`） |
| `ORCA_APP_ASAR` | 指定目标 `app.asar` 路径（用于安装、状态检查与卸载） |
| `DSH_WE_STEAM_ROOT` | 手动追加 Steam 库根目录（多个路径用 `,` 或 `;` 分隔） |
| `DSH_WE_FFMPEG` | 指定用于缩略图与视频转码的 `ffmpeg` 可执行文件路径 |

> [!TIP]
> 运行 `npm run status` 生成的 `.heartbeat.json` 含本机随机端口与会话信息，请勿公开分享。

---

## 目录结构与原理

<details>
<summary><b>展开查看完整目录结构与工作链路</b></summary>

```text
orca-wallpaper-engine/
├── docs/
│   └── preview.png               # README 实机截图
├── engine/                       # 上游 dsh-wallpaper-engine 1.5.4 核心与 8 个子包
│   ├── lib/                      # Steam 探测、库存扫描、媒体转码、WebWallGL 渲染与路由
│   ├── packages/                 # glass / parallax / seasonal / fx / fonts / mascot-avatar / composer-mascots / media-bridge
│   └── src/                      # 渲染层前端源码与跨源探测桥接
├── runtime/
│   ├── hook.cjs                  # Electron 主进程钩子：拉起本机服务、注入渲染包、适配 Windows 标题栏透明叠加
│   ├── bundle-renderer.mjs       # esbuild 渲染层打包脚本（内联 CSS 与图标资源）
│   ├── orca-bridge.mjs           # Orca 宿主桥接：DOM 语义标记、右侧壁纸侧边栏容器、顶部可拖拽启动图标
│   ├── orca-glass.css            # Orca 界面透明化、磨砂分层与主题变量映射
│   └── orca.svg                  # 顶部悬浮启动图标
├── scripts/
│   ├── install.mjs               # 一键检查、安装依赖、构建并注入 app.asar
│   ├── patch-asar.mjs            # ASAR 读写、完整性校验与安全卸载脚本
│   ├── status.mjs                # 运行状态诊断
│   └── verify*.mjs               # 自动化校验套件
└── server/
    └── index.mjs                 # 仅监听 127.0.0.1 随机端口的独立本地媒体与设置服务
```

**工作链路**：
1. `scripts/patch-asar.mjs` 在 `app.asar` 主入口写入一行带 `/* ORCA_WE_HOOK_V1 */` 标记的引导代码并更新校验头。
2. Orca 启动时，`runtime/hook.cjs` 以 `ELECTRON_RUN_AS_NODE=1` 拉起 `server/index.mjs`（仅绑定 `127.0.0.1` 随机端口），并在页面就绪后注入 `renderer.bundle.js`。
3. 渲染层由 `orca-bridge.mjs` 挂载壁纸与八大子包，通过 `orca-glass.css` 统一 Orca 各区域透明与磨砂层次；壁纸激活状态通过本地 IPC 同步至主进程，自动切换 Windows 原生 `titleBarOverlay` 透明度。

</details>

---

## 常见问题

<details>
<summary><b>1. 没有安装 Steam 版 Wallpaper Engine 也可以使用吗？</b></summary>

可以。打开右侧壁纸侧边栏后切换到本地上传标签页，即可直接上传图片或视频并创建自动轮播列表；所有玻璃、视差、滤镜与字体功能同样可用。
</details>

<details>
<summary><b>2. Wallpaper Engine 安装在其他盘符或自定义目录怎么办？</b></summary>

程序会自动读取 Windows 注册表与 `libraryfolders.vdf` 扫描所有盘符下的 Steam 库；如果使用独立解压目录或外置路径，可在设置面板中手动指定 `assets` 目录，或设置 `DSH_WE_STEAM_ROOT` 环境变量。
</details>

<details>
<summary><b>3. Orca 客户端版本更新后壁纸消失了怎么办？</b></summary>

Orca 官方覆盖更新 `app.asar` 后，在完全退出 Orca 的状态下重新执行一次 `node scripts/patch-asar.mjs`（或 `node scripts/install.mjs`）即可恢复。
</details>

---

## 来源与致谢

- 核心壁纸引擎与子包移植自 [elysia395/dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine)（1.5.4，[MIT License](engine/LICENSE)）。
- Scene 实时渲染由 [oneincase/webwallgl](https://github.com/oneincase/webwallgl) 驱动。
- 宿主透明化与液态玻璃分层设计参考 [mugonk/antigravity-wallpaper-engine](https://github.com/mugonk/antigravity-wallpaper-engine)。
- 分发或二次修改前，请自行核实第三方壁纸及媒体素材的原始授权。
