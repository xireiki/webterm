<p align="center">
  <img src="public/icons/icon.svg" alt="webterm" width="96">
</p>

<h1 align="center">webterm</h1>

<p align="center">An Alpine Linux terminal running in the browser. Boots a kernel in WebAssembly with <a href="https://www.npmjs.com/package/unkernel">unkernel</a> and uses <a href="https://xtermjs.org/">xterm.js</a> for the terminal UI.</p>

<p align="center"><a href="README.md">简体中文</a> | English</p>

## Features

- Boots an Alpine kernel in the browser with a full shell environment
- Multiple terminal tabs: create, switch, and close; inline images, Unicode 11 widths, WebGL rendering, and a built-in Nerd Font
- Configurable Termux-style quick keys at the bottom on mobile devices
- Terminals can reach the external network through a Wisp proxy (defaults to `wss://wisp.mercurywork.shop/`; multiple addresses are configurable and stored in browser localStorage)
- Join a Tailscale tailnet (or headscale): configure the login server, server public key, auth key, hostname, exit node, and accepting subnet routes; without an auth key you log in interactively through a login link. Configuration and node identity are stored in browser localStorage, and the auth key is removed automatically after authorization
- The data disk persists to browser OPFS, falling back to IndexedDB when OPFS is unavailable, and migrates an existing IndexedDB data disk automatically; files and changes are preserved across reloads
- The image and kernel are cached in OPFS; automatic release-tag updates can be enabled in the machine settings, and the kernel can boot offline once cached
- Export and import `.webterm` backups containing browser-side settings and the full data disk
- One-click clear of terminal data and disk reset
- Graphical disk file manager: browse, preview images and text, edit text files, upload, download, create folders, rename, delete
- File operations: permissions (chmod), owner (chown), ACL (Access / Default), and file attributes (chattr)
- Built-in kernel boot progress ring showing download, compilation, startup, and other stages
- Machine configuration: CPU count, memory, JIT, verbose boot logs, automatic updates, swap, and kernel command line
- Machine status panel: CPU, JIT, memory, storage, network, peripheral, and system metrics with 60-second charts
- Audio playback with volume and mute controls; switches and authorization status for microphone and camera devices
- Virtual display and GPU acceleration: the guest can output graphics via DRM/KMS and the page's graphics panel shows the output and forwards keyboard, mouse, and wheel input; guest GL is rendered with browser WebGL2 and VA-API video decoding uses browser WebCodecs; display, WebGL, Vulkan, sound, microphone, and camera can be toggled in device settings
- Pass USB devices to the guest via WebUSB (Chromium-based browsers only; protected interface classes such as HID, storage, audio, and video are unavailable)
- Chinese/English UI switching and selection of which browser shortcuts are left to the browser
- Installable as a PWA on desktop or home screen, with the app shell opening offline

## Requirements

- Node.js
- pnpm
- A modern browser. Multiple CPUs require a cross-origin isolated page (HTTPS or localhost); the dev/preview servers and `public/_headers` already set COOP/COEP. WebUSB is supported only in Chromium-based browsers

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
- Click the status button in the top bar to open the machine status panel with CPU, JIT, memory, storage, network, peripheral, and system metrics and 60-second charts.
- Click the top-left icon to open the settings panel, which provides machine configuration, disk files, language, network, audio, USB devices, devices, display, keyboard shortcuts, shortcut keys, backup / import, clear data, about, and other entries. The right side of the settings header links to the GitHub project.
- Click "Disk files" to open the file manager, which starts in `/home/term`. Double-click a folder to enter it and double-click a text file to edit it; after selecting a file you can preview, edit, download, rename, change permissions/owner/ACL/attributes, or delete it. You can also upload files, create folders, refresh, or go up one level from the top.
- Common image files can be previewed (png, jpg, jpeg, gif, webp, bmp, ico, svg, avif, up to 10 MiB). Text boxes support previewing and editing text files up to 512 KiB; binary files, images, and oversized files cannot be edited.
- Choose "Machine" in the settings panel to open machine configuration: set CPU count, memory, JIT, verbose boot logs, automatic kernel and image updates, swap, and kernel command line. Changes are saved immediately and take effect after clicking "Restart kernel" to reload the page; multiple CPUs require a cross-origin isolated page, otherwise it falls back to 1 CPU.
- Choose "Language" in the settings panel to switch between Chinese and English; the change applies immediately and is stored in the current browser. Without a saved choice, the browser language is detected.
- Choose "Network" in the settings panel to open network settings: enter one Wisp proxy address per line, leaving it empty restores the default; enable Tailscale and configure the login server, server public key (headscale), auth key, hostname, exit node, accepting subnet routes, and "Forget this device". Without an auth key a login link pops up and can also be opened from the network settings; the network item in the settings panel shows Tailscale connection status. Saving settings reloads the page and restarts the kernel. Clearing terminal data does not clear Tailscale configuration or node identity, but clearing browser site data clears all local data including Tailscale configuration and node identity.
- Choose "Audio" in the settings panel to open the volume slider and mute control; the top-bar audio button starts playback or toggles mute. Changes apply immediately and are stored in the current browser.
- Click "USB devices" in the settings panel to open the USB panel: click "Connect USB device" and choose a device in the browser prompt; in the guest it can be accessed with `lsusb`, `adb`, `/dev/ttyUSB0`, etc. Devices disconnect automatically when unplugged and can also be detached manually in the panel. Due to WebUSB restrictions, protected interface devices such as USB drives, keyboards and mice, cameras, and sound cards are not passed through; for non-Chromium browsers such as Firefox and Safari, the button is disabled.
- Choose "Devices" in the settings panel to toggle display, WebGL, Vulkan, sound, microphone, and camera. Missing browser permissions are requested when the guest first uses a device; the panel shows microphone and camera status and offers permission retry. Changes are saved immediately and take effect after clicking "Restart kernel".
- Click "Display" in the settings panel to switch to the graphics panel. After running a graphics program in the guest or `mpv --vo=drm file.mp4`, the output is shown in the panel; after clicking the canvas, keyboard, mouse, and wheel input is forwarded to guest evdev (except keys selected as browser shortcuts). For VA-API hardware decoding, install `libva`, `libva-utils`, and Mesa packages in the guest, check available profiles with `vainfo`, then add `--hwdec=vaapi` to mpv. When the browser does not support WebGL2, the display falls back to reading the framebuffer frame by frame with a lower frame rate.
- Click "Keyboard shortcuts" in the settings panel to open the keyboard diagram; click a key to leave it to the browser, and click again to send it to the terminal. The selection is stored in the current browser.
- Click "Shortcut keys" in the settings panel to edit `~/.webterm/webterm.properties`, which configures the Termux-style quick keys shown at the bottom on mobile devices using the same format as Termux's `extra-keys`:

  ```
  extra-keys = [['ESC','/','-','HOME','UP','END','PGUP'],
                ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]
  ```

  Supported key names are `ESC` `TAB` `ENTER` `BACKSPACE` `HOME` `END` `PGUP` `PGDN` `UP` `DOWN` `LEFT` `RIGHT`, modifier keys `CTRL` `ALT`, and any single character. Strings may use single or double quotes, `#` starts a comment, and `extra-keys` may span multiple lines; unknown properties are ignored. Without configuration the default layout is used. Saving in the settings panel takes effect immediately; changes made in the terminal or file manager take effect after reloading the page.
- Choose "Backup / Import" in the settings panel: backup downloads a `.webterm` file containing all `webterm.*` browser-side settings (Wisp, Tailscale configuration and node identity, auth key, audio, devices, machine configuration, UI language, keyboard shortcuts, etc.) and the full terminal data disk; import asks for confirmation, then overwrites the current configuration and data disk with the backup file and reloads the page. Backup files contain sensitive credentials; keep them safe.
- Choose "Clear data" in the settings panel to clear terminal data: it resets files and changes saved on the data disk (both OPFS and IndexedDB) and reloads the page. This cannot be undone; browser-side settings and the image/kernel cache are not cleared.

## Project structure

```
index.html        Page markup and boot styles
vite.config.ts    Vite build configuration and COOP/COEP headers
src/
  main.ts         Entry point: assembles services and UI, handles startup, state, and lifecycle
  style.css       UI styles
  domain/         Pure domain logic: ACL, audio, backup format, browser shortcuts, devices, image cache, formatting, i18n, quick key config, machine settings, paths
  services/       Infrastructure: kernel lifecycle, data disk, disk access, guest config, Wisp, Tailscale, image/kernel cache, audio, devices, machine settings, backup, locale, PWA
  ui/             UI: boot screen, terminal tabs, quick keys, file manager, graphics view, machine config, status panel, forms, i18n, and dialogs
public/
  kwfs            ACL helper binary (built from tools/kwfs.c)
  manifest.webmanifest  PWA manifest
  sw.js           Service Worker, caches app shell and static assets
  _headers        Production COOP/COEP response headers
  fonts/          Built-in terminal font and license
  icons/          PWA icons
tools/kwfs.c      Source for the getxattr / setxattr / removexattr helper
tests/            Unit tests (node --test)
```

## Data and storage

The terminal data disk is persisted in the browser and uses OPFS first, falling back to IndexedDB when OPFS is unavailable; an existing IndexedDB data disk is migrated automatically on first preparation and old blocks are cleaned up in the background. The disk only exists in the current browser; clearing browser site data or using the clear data button on the page deletes the terminal disk contents.

Browser-side settings are stored in localStorage under `webterm.*` keys and are therefore included in backups; image and kernel cache metadata is also stored in localStorage under separate keys and is not included in backups.

`public/kwfs` is compiled from `tools/kwfs.c` and is used in the guest to read and write extended attributes, supporting the file manager's ACL features.

The Alpine image is not distributed with the repository. On first boot or when the cache is invalid, the page resolves the latest [unkernel](https://github.com/pithings/unkernel) release and downloads the image and kernel through `https://gh-proxy.org`, caching them in browser OPFS (`webterm-distro`, `webterm-kernel`); later boots prefer the local cache. When "Automatically update kernel and image" is enabled in the machine settings, the release is checked in the background and the cache is refreshed when the tag changes. The download proxy and image version can be overridden with `VITE_GH_PROXY` and `VITE_UNKERNEL_RELEASE_TAG` in `.env`, see `.env.example`. The Service Worker caches static assets so the page opens offline; booting offline requires a cached image and kernel, otherwise the image cannot be downloaded to boot the kernel.

## Credits

Thanks to these open source projects:

- [unkernel](https://github.com/pithings/unkernel): WebAssembly kernel and runtime
- [xterm.js](https://xtermjs.org/) (including `addon-fit`, `addon-image`, `addon-unicode11`, `addon-webgl`): terminal UI
- [animejs](https://animejs.com/): dialog and boot screen animations
- [Nerd Fonts](https://www.nerdfonts.com/): built-in JetBrains Mono Nerd Font
- [Alpine Linux](https://alpinelinux.org/): guest system image

## License

This project is licensed under [GPL-3.0](LICENSE).
