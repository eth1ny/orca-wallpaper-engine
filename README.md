# Orca Wallpaper Engine

[English](README.en.md) · 非官方 Orca 桌面扩展

![Orca Wallpaper Engine](docs/preview.png)

为 Orca 桌面端提供动态壁纸（图片、视频、WebGL 实时场景、网页壁纸）与一体化液态磨砂玻璃界面。点击顶部偏右的[银白流体曲线图标](runtime/orca.svg)（可沿顶部左右拖动并自动保存位置，聚焦后按 `←` / `→` 微调、`Home` 复位），或按 `Ctrl+Alt+S` / `Ctrl+Alt+W`（macOS 为 `Cmd+Option+S` / `Cmd+Option+W`）即可在右侧打开壁纸库侧边栏。

## 主要特性

- **统一透明与磨砂分层**：底层全屏壁纸画布、中间全透明工作区（对话、终端与编辑器统一透出）、左侧磨砂导航栏与底部悬浮输入胶囊，支持 Windows 原生窗口控制栏透明适配。
- **Steam 创意工坊联动**：打开侧边栏时自动扫描本地 Steam 库中的 Wallpaper Engine 创意工坊内容（支持多盘符与自定义路径）；扫描仅建立索引，选中后即时应用。
- **本地上传与自动轮播**：无需安装 Wallpaper Engine，也可上传本地图片/视频，创建轮播列表、设置切换顺序与间隔并开启自动轮播。
- **八大增强子包**：集成液态玻璃（Glass）、视差（Parallax）、季节特效（Seasonal）、屏幕滤镜（FX）、自定义字体（Fonts）、头像挂件（Mascot Avatar）、输入框萌宠（Composer Mascots）与媒体桥接（Media Bridge）。
- **本地隐私存储**：壁纸选择、轮播配置与外观参数保存于本机 `~/.orca-wallpaper-engine/config.json`（可通过 `ORCA_WE_DATA_DIR` 重定向）。壁纸扩展不向 Agent 注入提示词，也不调用模型。

## 安装和更新

已安装且指向本项目的用户，在渲染包更新后完全退出 Orca（包括托盘）再启动即可。源码有变化时先运行 `npm run build`。

首次安装需要 Node.js 22.12+ 和 npm。完全退出 Orca，在项目根目录执行以下命令。Windows、macOS 和 Linux 共用同一份源码与命令。

```sh
node scripts/install.mjs
```

安装器检查客户端、安装依赖、构建并修改 `resources/app.asar`，从项目绝对路径加载扩展。请保留可信项目目录。自定义路径可用 `node scripts/install.mjs --target "/path/to/app.asar"`，或设置 `ORCA_APP_ASAR`，方便诊断和卸载时使用同一目标。

只在允许修改的安装上使用。已签名的 macOS 应用、只读或受完整性保护的安装可能无法使用。请保留安全保护。已在 Windows 上验证宿主与测试安装包，macOS 和 Linux 仅验证了模拟路径与部分安装检查，真实窗口仍需验收。

## 诊断与卸载

- 启动后运行 `npm run status`，检查加载路径、心跳和宿主服务。服务仅监听本机随机端口。心跳含会话凭据，请勿分享。
- 缩略图和转码优先使用指定的 `DSH_WE_FFMPEG`、项目内置或系统 PATH 中的 FFmpeg。缺少时可能联网下载并校验。只加载可信的网页与场景壁纸。
- 开发自检依次运行 `npm ci`、`npm run build`、`npm run verify`。测试使用临时配置与安装包副本，读取本机图库。DOM 测试模拟图片解码，不覆盖真实窗口布局。
- 启动前设置 `ORCA_WE_DISABLE=1` 可临时停用。完全退出后运行 `npm run unpatch` 卸载。仅在备份可逐字节重建当前安装时整体恢复，否则只移除本扩展入口。用户数据保留。更新 Orca 后请重新检查兼容性。

## 来源

基于 [dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine) 1.5.4，宿主适配参考 [antigravity-wallpaper-engine](https://github.com/mugonk/antigravity-wallpaper-engine)。Orca 启用八个功能子包。见[上游 MIT 许可](engine/LICENSE)，分发前请核实第三方素材授权。
