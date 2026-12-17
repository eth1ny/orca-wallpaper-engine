# Orca Wallpaper Engine

[中文](README.md) · Unofficial Orca desktop extension

![Orca Wallpaper Engine](docs/preview.png)

Dynamic wallpapers (images, videos, real-time WebGL scenes, and web wallpapers) with an integrated frosted liquid-glass UI for the Orca desktop client. Click the [silver wave icon](runtime/orca.svg) near the top right (drag horizontally along the top edge to save its position, or focus it and use `←` / `→` to adjust and `Home` to reset), or press `Ctrl+Alt+S` / `Ctrl+Alt+W` (`Cmd+Option+S` / `Cmd+Option+W` on macOS) to open the right-docked wallpaper sidebar.

## Features

- **Unified Transparent & Frosted Layers**: Full-viewport wallpaper canvas underneath a transparent center workspace (chat, terminal, and editor), paired with a frosted left sidebar, floating glass composer, and transparent Windows titlebar controls.
- **Steam Workshop Discovery**: Automatically indexes local Wallpaper Engine Workshop items across Steam libraries and custom drives; items are applied on selection.
- **Local Uploads & Rotation**: Works even without Wallpaper Engine—upload local media, organize playlists, configure order and intervals, and enable automatic rotation.
- **Eight Functional Subpackages**: Includes Glass, Parallax, Seasonal, FX, Fonts, Mascot Avatar, Composer Mascots, and Media Bridge.
- **Local-First Storage**: Saves selections, playlists, and appearance settings in `~/.orca-wallpaper-engine/config.json` (relocatable via `ORCA_WE_DATA_DIR`). Wallpaper operations add no agent prompts and call no language model.

## Installation and updates

If your hook points to this project, quit Orca including the tray process and relaunch after a bundle update. Run `npm run build` first if you changed the source.

For a new installation, install Node.js 22.12+ and npm, quit Orca completely and run the following from the project root on Windows, macOS or Linux.

```sh
node scripts/install.mjs
```

The installer checks the client, installs dependencies, builds the extension and modifies `resources/app.asar` to load from the absolute project path. Keep this trusted directory in place. For custom locations use `node scripts/install.mjs --target "/path/to/app.asar"` or set `ORCA_APP_ASAR` for installation, status and removal.

Use only where permitted. Signed macOS applications, read-only installs and integrity protection may prevent installation. Keep protections enabled. Windows host and fixture checks have run. macOS and Linux coverage is limited to simulated paths and selected installer checks. Live desktop validation is pending.

## Diagnostics and removal

- Run `npm run status` after launch to check the hook, heartbeat and host. The host uses a random loopback port. Keep heartbeat credentials private.
- Thumbnails and transcoding prefer `DSH_WE_FFMPEG`, bundled FFmpeg, then system PATH. A missing binary may trigger a verified download. Only load trusted web and scene content.
- For development run `npm ci`, `npm run build` and `npm run verify` in order. Tests read the local library and use disposable settings and archive fixtures. DOM tests simulate image decoding and do not check desktop layout.
- Set `ORCA_WE_DISABLE=1` before launch to disable temporarily. Quit Orca and run `npm run unpatch` to remove. Removal restores the backup only if it can reproduce the patched archive byte for byte. Otherwise it removes only this hook. User data remains. Check compatibility after Orca updates.

## Credits

Based on [dsh-wallpaper-engine](https://github.com/elysia395/dsh-wallpaper-engine) 1.5.4 with host integration informed by [antigravity-wallpaper-engine](https://github.com/mugonk/antigravity-wallpaper-engine). Orca enables eight functional subpackages. See the [upstream MIT license](engine/LICENSE). Check third-party media rights before redistribution.
