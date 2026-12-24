<p align="center">
  <img src="public/icons/icon.svg" alt="webterm" width="96">
</p>

<h1 align="center">webterm</h1>

<p align="center">An Alpine Linux terminal running in the browser. Boots a kernel in WebAssembly with <a href="https://www.npmjs.com/package/unkernel">unkernel</a> and uses <a href="https://xtermjs.org/">xterm.js</a> for the terminal UI.</p>

<p align="center"><a href="README.md">简体中文</a> | English</p>

## Features

- Boots an Alpine kernel in the browser with a full shell environment
- Multiple terminal tabs: create, switch, and close
- Quick keys at the bottom on mobile devices
- Terminals can reach the external network through a Wisp proxy (defaults to `wss://wisp.mercurywork.shop/` and `wss://wisp.unkernel.dev:6680/`; click the top-left icon to open settings and customize it, stored in browser localStorage)
- Join a Tailscale tailnet (or headscale): enable it in the network settings panel and configure auth key, login server, hostname, subnet routes, and exit node; without an auth key you log in interactively through a login link. Node identity is stored in browser localStorage, and the auth key is removed automatically after authorization
- The data disk persists to browser IndexedDB, preserving files and changes across reloads
- One-click clear of terminal data and disk reset
- Graphical disk file manager: browse, preview and edit text files, upload, download, create folders, rename, delete
- File operations: permissions (chmod), owner (chown), ACL (Access / Default), and file attributes (chattr)
- Built-in kernel boot progress ring showing download, compilation, startup, and other stages
- Virtual display and GPU acceleration: the guest can output graphics via DRM/KMS and the page's graphics panel shows the output; guest GL is rendered with browser WebGL2, and VA-API video decoding uses browser WebCodecs
- Pass USB devices to the guest via WebUSB (Chromium-based desktop browsers only; protected interface classes such as HID, storage, audio, and video are unavailable)
- Installable as a PWA on desktop or home screen, with the app shell opening offline

## Requirements

- Node.js
- pnpm

## Install and run

```sh
pnpm install
pnpm dev
```

Build a production version:

```sh
pnpm build
```

Preview the build output locally:

```sh
pnpm preview
```

Type check:

```sh
pnpm typecheck
```

Run unit tests:

```sh
pnpm test
```

## Usage

Opening the page downloads and boots the kernel automatically, then enters the terminal with the default user `term`. The password for both `root` and `term` is `term`.

- Click `+` in the top bar to create a terminal tab; click `×` on a tab to close it.
- Click the top-left icon to open the settings panel, then choose "Disk files" to open the file manager, which starts in `/home/term`. Double-click a folder to enter it and double-click a text file to edit it; after selecting a file you can preview, edit, download, rename, change permissions/owner/ACL/attributes, or delete it. You can also upload files, create folders, refresh, or go up one level from the top.
- Text boxes support previewing and editing text files up to 512 KiB.
- Choose "Backup / Import" in the settings panel: backup downloads a `.webterm` file containing browser-side configuration (Wisp, Tailscale configuration and node identity, auth key, etc.) and the full terminal data disk; import overwrites the current configuration and data disk with the backup file and reloads the page. Backup files contain sensitive credentials; keep them safe.
- Choose "Clear data" in the settings panel to clear terminal data, deleting files and changes saved on the disk and reloading the page. This cannot be undone.
- Choose "Network" in the settings panel to open the network settings: change the Wisp proxy, or enable Tailscale and configure login server, auth key, hostname, subnet routes, and exit node. Without an auth key a login link pops up; network items in the settings panel show Tailscale connection status. Saving settings reloads the page and restarts the kernel; clearing browser site data or clicking "Clear terminal data" does not clear Tailscale configuration or node identity. Use "Forget this device" in the network settings to clear them.
- Click "Display" in the settings panel to switch to the graphics panel. After running a graphics program in the guest or `mpv --vo=drm file.mp4`, the output is shown in the panel; keyboard input is still sent through the terminal. For VA-API hardware decoding, install `libva`, `libva-utils`, and Mesa packages in the guest, check available profiles with `vainfo`, then add `--hwdec=vaapi` to mpv. When the browser does not support WebGL2, the display falls back to reading the framebuffer frame by frame with a lower frame rate.
- Click "USB devices" in the settings panel to open the USB panel: click "Connect USB device" and choose a device in the browser prompt; in the guest it can be accessed with `lsusb`, `adb`, `/dev/ttyUSB0`, etc. Devices disconnect automatically when unplugged. Due to WebUSB restrictions, protected interface devices such as USB drives, keyboards and mice, cameras, and sound cards are not passed through; for non-Chromium browsers such as Firefox and Safari, the button is disabled.
- On mobile devices, Termux-style quick keys appear at the bottom; the key layout is configured in the guest at `~/.webterm/webterm.properties` using the same format as Termux's `extra-keys`:

  ```
  extra-keys = [['ESC','/','-','HOME','UP','END','PGUP'],
                ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]
  ```

  Supported key names are `ESC` `TAB` `ENTER` `BACKSPACE` `HOME` `END` `PGUP` `PGDN` `UP` `DOWN` `LEFT` `RIGHT`, modifier keys `CTRL` `ALT`, and any single character. Strings may use single or double quotes, `#` starts a comment, and `extra-keys` may span multiple lines; unknown properties are ignored. Without configuration the default layout is used. Click "Quick keys" in the settings panel to edit it with immediate effect; changes made in the terminal or file manager take effect after reloading the page.

## Project structure

```
index.html        Page markup and boot styles
src/
  main.ts         Entry point: assembles services and UI, handles startup, state, and lifecycle
  style.css       UI styles
  domain/         Pure domain logic: paths, formatting, ACL encoding/decoding, quick key config
  services/       Infrastructure: kernel lifecycle, disk access, guest config, Wisp, PWA
  ui/             UI: boot screen, terminal tabs, quick keys, file manager, forms, status bar
public/
  kwfs            ACL helper binary (built from tools/kwfs.c)
  manifest.webmanifest  PWA manifest
  sw.js           Service Worker, offline app shell caching
  icons/          PWA icons
tools/kwfs.c      Source for the getxattr / setxattr / removexattr helper
tests/            Domain logic unit tests
```

## Data and storage

The terminal data disk is persisted as a data disk in the browser's IndexedDB and only exists in the current browser. Clearing browser site data or using the clear data button on the page deletes the terminal disk contents.

`public/kwfs` is compiled from `tools/kwfs.c` and is used in the guest to read and write extended attributes, supporting the file manager's ACL features.

The Alpine image is not distributed with the repository; the page downloads it on startup from the latest [unkernel](https://github.com/pithings/unkernel) release through `https://gh-proxy.org`. The download proxy and image version can be overridden with `VITE_GH_PROXY` and `VITE_UNKERNEL_RELEASE_TAG` in `.env`, see `.env.example`. The Service Worker caches static assets so the page opens offline, but the image still cannot be downloaded to boot the kernel while offline.

## Credits

Thanks to these open source projects:

- [unkernel](https://github.com/pithings/unkernel): WebAssembly kernel and runtime
- [xterm.js](https://xtermjs.org/) (including `addon-fit` and `addon-image`): terminal UI
- [Alpine Linux](https://alpinelinux.org/): guest system image

## License

This project is licensed under [GPL-3.0](LICENSE).
