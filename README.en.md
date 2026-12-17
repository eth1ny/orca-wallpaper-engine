<div align="center">

<h1>Orca Wallpaper Engine</h1>

<p>
  <strong>Dynamic local wallpapers and frosted liquid-glass UI for the Orca desktop client</strong>
</p>

<p>
  <a href="README.md"><img src="https://img.shields.io/badge/lang-%E4%B8%AD%E6%96%87-38bdf8?style=for-the-badge&labelColor=0f172a" alt="中文 README" height="24" /></a>
  <a href="engine/LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge&labelColor=0f172a" alt="License: MIT" height="24" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.12.0-0ea5e9?style=for-the-badge&logo=node.js&logoColor=white&labelColor=0f172a" alt="Node.js >= 22.12" height="24" />
  <a href="https://github.com/elysia395/dsh-wallpaper-engine"><img src="https://img.shields.io/badge/Adapted%20from-dsh--wallpaper--engine-ec4899?style=for-the-badge&logo=github&labelColor=0f172a" alt="Upstream: dsh-wallpaper-engine" height="24" /></a>
</p>

<p>
  <a href="#showcase">Showcase</a> ·
  <a href="#features">Features</a> ·
  <a href="#supported-formats">Formats</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#diagnostics--removal">Diagnostics & Removal</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#credits">Credits</a>
</p>

</div>

> [!NOTE]
> **Project Note**: `orca-wallpaper-engine` is an unofficial wallpaper and liquid-glass extension for the Orca desktop client, adapted from [`elysia395/dsh-wallpaper-engine`](https://github.com/elysia395/dsh-wallpaper-engine) 1.5.4. Real-time Scene wallpapers are powered by [`oneincase/webwallgl`](https://github.com/oneincase/webwallgl), with host glass layering informed by [`mugonk/antigravity-wallpaper-engine`](https://github.com/mugonk/antigravity-wallpaper-engine).

---

## Showcase

<div align="center">
  <img src="docs/preview.png" alt="Orca Wallpaper Engine live screenshot" width="100%" />
  <p><sub>Full-screen dynamic wallpaper behind a transparent workspace (chat, terminal, and editor), frosted left sidebar, floating glass composer, and right-docked wallpaper drawer</sub></p>
</div>

---

## Features

- **Three-Layer Transparent & Frosted UI**
  - **Bottom Wallpaper Layer (`z-index: -2`)**: Full-viewport canvas rendering images, videos, WebGL scenes, and web wallpapers without affecting host layout.
  - **Transparent Center Workspace**: Chat, terminal (including light-theme transparency adaptation), and editor share a unified transparent surface with a subtle contrast veil on `#root` for legibility.
  - **Frosted Chrome & Native Titlebar Integration**: Independent `backdrop-filter` glass on the left sidebar and floating composer, plus automatic transparent `titleBarOverlay` syncing for Windows window controls.
- **Right-Docked Wallpaper Drawer**
  - Click the [silver wave icon](runtime/orca.svg) near the top right (drag horizontally along the top edge to save its position, or focus it and use `←` / `→` to adjust and `Home` to reset), or press `Ctrl+Alt+S` / `Ctrl+Alt+W` (`Cmd+Option+S` / `Cmd+Option+W` on macOS) to slide open the right-docked wallpaper sidebar without blocking the workspace. Press `Esc` or click the close button/icon to dismiss.
- **Multi-Drive Steam Workshop Discovery**
  - Automatically probes Windows Registry and `libraryfolders.vdf` across all Steam library drives to index Wallpaper Engine Workshop items on demand, with support for custom `assets` paths.
- **Local Uploads & Rotation Without Steam**
  - Upload local images or videos, organize rotation playlists, configure order and intervals, and run automatic rotation while Orca is open.
- **Eight Functional Subpackages**
  - Includes `glass`, `parallax`, `seasonal`, `fx`, `fonts`, `mascot-avatar`, `composer-mascots`, and `media-bridge`.
- **Local-First & Zero Agent Interference**
  - Saves settings, uploads, and cache under `~/.orca-wallpaper-engine/` (relocatable via `ORCA_WE_DATA_DIR`). Wallpaper features add no agent prompts and make no model calls.

---

## Supported Formats

| Type | Renderer | Notes |
| :--- | :--- | :--- |
| **Scene** | Bundled `webwallgl` WebGL engine | Cross-origin `MessageChannel` stats & control sync, FPS cap, anti-aliasing, pointer interaction, automatic static fallback |
| **Web** | Sandboxed `iframe` + WE API shim | Served from an isolated loopback origin with interactive property support |
| **Video** | Native video element + Range streaming | Volume/mute controls and automatic pause when hidden or occluded |
| **Picture / Slideshow** | Direct local loading + timed crossfade | Configurable playlist order and rotation interval |
| **Custom Uploads** | Local images / videos | Stored locally under `~/.orca-wallpaper-engine/uploads/` (configurable) |
| **Application** | Not supported | External executable wallpapers are automatically skipped during indexing and rotation |

---

## Installation

### Prerequisites

- **Node.js**: `>= 22.12.0` and `npm`
- **Host Client**: Orca desktop client installed (Windows, macOS, and Linux share the same codebase and installer)
- **Optional**: Steam Wallpaper Engine for Workshop scanning (local uploads and rotation work without it)

### Steps

1. Clone this repository and quit Orca completely (including any tray process).
2. Run the installer from the repository root:

```sh
git clone https://github.com/eth1ny/orca-wallpaper-engine.git
cd orca-wallpaper-engine
node scripts/install.mjs
```

The installer verifies your Node.js version and Orca installation, installs dependencies, builds the renderer bundle, and patches `resources/app.asar` to load from the current repository directory (keep this directory in place).

For custom install locations, pass `--target` or set `ORCA_APP_ASAR`:

```sh
node scripts/install.mjs --target "/path/to/app.asar"
```

> [!IMPORTANT]
> Use only where modifying the client is permitted. Signed macOS bundles, read-only installs, or integrity-protected environments may block patching `app.asar`. Full desktop UI and host integration have been verified on Windows; macOS and Linux coverage is limited to simulated paths and installer checks.

### Updating

After pulling source updates, rebuild and relaunch Orca:

```sh
npm run build
```

---

## Diagnostics & Removal

### Commands

| Command | Description |
| :--- | :--- |
| `npm run status` | Inspect `app.asar` hook status, host heartbeat, and active loopback port |
| `npm run build` | Rebuild `runtime/renderer.bundle.js` and client bundles |
| `npm run verify` | Run the full verification suite (installer tests, server routes/CORS, cross-origin scene checks, UI glass regressions, Steam-free upload & rotation) |
| `npm run unpatch` | Quit Orca completely and remove the hook (restores backup when byte-exact, otherwise removes only this hook) |

### Environment Variables

| Variable | Description |
| :--- | :--- |
| `ORCA_WE_DISABLE=1` | Temporarily disable the extension before launching Orca |
| `ORCA_WE_DATA_DIR` | Relocate config, uploads, and cache root (default `~/.orca-wallpaper-engine`) |
| `ORCA_APP_ASAR` | Override target `app.asar` path for install, status, and unpatch |
| `DSH_WE_STEAM_ROOT` | Additional Steam library root paths (`,` or `;` separated) |
| `DSH_WE_FFMPEG` | Custom `ffmpeg` executable path for thumbnails and transcoding |

> [!TIP]
> Heartbeat diagnostics contain local session details; keep `.heartbeat.json` private.

---

## Architecture

<details>
<summary><b>Expand repository layout and runtime flow</b></summary>

```text
orca-wallpaper-engine/
├── docs/
│   └── preview.png               # Showcase screenshot
├── engine/                       # Upstream dsh-wallpaper-engine 1.5.4 core & 8 subpackages
│   ├── lib/                      # Steam discovery, inventory, media transcoding, WebWallGL, routes
│   ├── packages/                 # glass / parallax / seasonal / fx / fonts / mascot-avatar / composer-mascots / media-bridge
│   └── src/                      # Renderer client source & cross-origin bridge
├── runtime/
│   ├── hook.cjs                  # Electron main-process hook (local server, bundle injection, Windows titlebar overlay)
│   ├── bundle-renderer.mjs       # esbuild bundler for renderer.bundle.js
│   ├── orca-bridge.mjs           # Host integration: DOM tagging, right-docked drawer, draggable top icon
│   ├── orca-glass.css            # Transparent workspace, frosted chrome & theme token mapping
│   └── orca.svg                  # Floating launcher icon
├── scripts/
│   ├── install.mjs               # Dependency install, build, and ASAR patching
│   ├── patch-asar.mjs            # ASAR integrity-aware patch/unpatch utility
│   ├── status.mjs                # Runtime diagnostics
│   └── verify*.mjs               # Automated verification suite
└── server/
    └── index.mjs                 # Loopback-only (127.0.0.1) HTTP media & settings server
```

**Runtime Flow**:
1. `scripts/patch-asar.mjs` inserts a single `/* ORCA_WE_HOOK_V1 */` loader line into `app.asar` and updates the ASAR header digest.
2. On launch, `runtime/hook.cjs` spawns `server/index.mjs` via `ELECTRON_RUN_AS_NODE=1` on a random `127.0.0.1` port and injects `renderer.bundle.js` into Orca windows.
3. `orca-bridge.mjs` mounts the wallpaper engine and subpackages while `orca-glass.css` maps Orca's surfaces; wallpaper state syncs over local IPC to keep Windows `titleBarOverlay` transparent when active.

</details>

---

## FAQ

<details>
<summary><b>1. Can I use this without Steam Wallpaper Engine installed?</b></summary>

Yes. Open the right wallpaper sidebar and switch to the upload tab to add local images or videos and create an automatic rotation playlist. All glass, parallax, effects, and font features work independently of Steam.
</details>

<details>
<summary><b>2. What if my Wallpaper Engine library is on another drive or custom path?</b></summary>

The scanner reads the Windows Registry and `libraryfolders.vdf` across all Steam library drives. You can also set a custom `assets` folder in settings or pass `DSH_WE_STEAM_ROOT`.
</details>

<details>
<summary><b>3. What happens after an official Orca update?</b></summary>

If an Orca update replaces `app.asar`, quit Orca completely and re-run `node scripts/patch-asar.mjs` (or `node scripts/install.mjs`) to restore the extension.
</details>

---

## Credits

- Core wallpaper engine and subpackages adapted from [elysia395/dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine) (1.5.4, [MIT License](engine/LICENSE)).
- Real-time Scene rendering powered by [oneincase/webwallgl](https://github.com/oneincase/webwallgl).
- Host transparency and liquid-glass layering informed by [mugonk/antigravity-wallpaper-engine](https://github.com/mugonk/antigravity-wallpaper-engine).
- Verify third-party wallpaper and media licenses before redistribution.
