# webterm 项目结构说明

本文档说明当前仓库的目录分层、模块职责、启动与数据流、存储位置和常见修改入口，方便后续维护。项目规范以 `AGENTS.md` 为准。

## 技术栈与运行

- Vite + TypeScript，浏览器端应用。
- `unkernel`：在 WebAssembly 中运行 Alpine Linux 内核，提供 PTY、数据盘、网络、显示、音频、USB 等能力。
- `@xterm/xterm` 及 fit/image/unicode11/webgl addon：终端界面。
- `animejs`：对话框与启动屏动画。
- PWA：`public/manifest.webmanifest` 与 `public/sw.js`。

常用命令：

```sh
pnpm dev
pnpm typecheck
pnpm test
pnpm build
pnpm preview
pnpm deploy
```

环境变量见 `.env.example`：

- `VITE_GH_PROXY`：unkernel release 下载代理前缀，默认 `https://gh-proxy.org/`。
- `VITE_UNKERNEL_RELEASE_TAG`：固定 unkernel release tag，留空自动解析 latest。

`vite.config.ts` 在 dev/preview 中注入 COOP/COEP 响应头，生产部署头在 `public/_headers` 中配置。多 CPU 等能力依赖跨源隔离。

## 分层与依赖方向

```text
src/domain/    纯领域逻辑和配置模型，不依赖 services 或 ui
src/services/  基础设施实现，依赖 domain，不依赖 ui
src/ui/        界面层，使用 domain 和 services
src/main.ts    入口组装：连接服务与界面，管理启动流程和生命周期
```

现状说明：

- `src/domain/i18n.ts` 维护当前语言和翻译函数，domain、services、ui 中的报错与文案都可直接调用 `t()`。
- 部分既有 UI 模块会直接导入 services（如 `ui/files.ts` 使用 `DiskService`，`ui/wisp-dialog.ts` 读写网络设置），修改时保持现有最小改动风格；新增跨层能力时优先在 `main.ts` 组装或由 UI 接收回调。
- `main.ts` 负责所有服务加载、界面初始化、事件绑定和启动/退出生命周期。

## 目录与文件职责

### 根目录

- `index.html`：页面骨架、静态文本、顶栏、文件管理器与所有 `<dialog>` 容器。静态文案通过 `data-i18n`、`data-i18n-title`、`data-i18n-aria-label`、`data-i18n-placeholder` 接入翻译。
- `src/main.ts`：应用入口。初始化 i18n、绑定顶栏和设置按钮、管理备份/导入/清除数据、执行 `boot()`、启动进度、音频/显示轮询、会话退出清理。
- `src/style.css`：全部界面样式，包括表单控件、对话框、终端、文件管理器、状态面板、移动端快捷按键等。
- `vite.config.ts`：Vite 构建配置与隔离响应头。
- `tsconfig.json`：TypeScript 配置，包含 `src`，严格模式，`moduleResolution: bundler`。
- `package.json`：依赖与脚本。
- `README.md`：面向用户的功能与使用说明。
- `AGENTS.md`：项目开发规范。
- `PROJECT_STRUCTURE.md`：本文档。

### `src/domain/`

纯函数、数据模型、配置规范化与协议编解码。

- `acl.ts`：POSIX ACL 扩展属性常量（`system.posix_acl_access`、`system.posix_acl_default`），ACL 字节与文本行互相转换，自动补 mask。
- `audio.ts`：音频设置类型、默认值、规范化、音量钳制，PCM `u8` / `s16le` 音量缩放。
- `backup.ts`：`.webterm` 备份容器格式。定义 magic `WEBTERM_BACKUP_V1`、格式名、版本，构建/解析头部 JSON 与磁盘数据。
- `browser-keys.ts`：浏览器快捷键键盘布局、合法 key code 集合与选择列表规范化。
- `devices.ts`：显示、WebGL、Vulkan、声音、麦克风、摄像头开关模型与规范化。
- `distro-cache.ts`：镜像与内核缓存元数据校验、缓存文件名生成、`CachedDistroBlockDevice` 只读块设备适配。
- `format.ts`：字节大小格式化 `formatSize`、错误消息提取 `errorText`。
- `i18n.ts`：中英文词典、`MessageKey` 类型、语言检测/规范化、当前语言状态与 `t(key, vars)` 插值。`zh` 作为 key 类型来源，`en` 必须覆盖全部 key。
- `host-mounts.ts`：宿主机挂载目录规范化与校验、默认挂载目录推导、目标目录冲突检查。
- `keys-config.ts`：Termux `extra-keys` 配置解析、默认键位、默认配置文件文本、按键到终端字节序列转换、`CTRL`/`ALT` 修饰键处理。
- `machine.ts`：CPU、内存、JIT、详细日志、自动更新、swap、内核命令行设置及规范化；内存档位与自动内存标签。
- `paths.ts`：路径拼接、父目录、文件名、名称合法性校验。

### `src/services/`

浏览器与内核基础设施封装。

- `kernel.ts`：`KernelSession` 类。负责下载/解析 unkernel release、缓存优先启动与失败回退、构建 `createKernel` 参数（CPU、内存、swap、JIT、cmdline、Wisp/Tailscale、数据盘后端、音频、麦克风、摄像头、USB、显示器、GL/VK）、guest 用户初始化、PTY/exec/spawn、显示帧接口、CPU 时间与内存统计、停止/重置数据盘、导出数据盘。环境变量也在此读取。
- `distro-cache.ts`：OPFS 目录 `webterm-distro` / `webterm-kernel` 中的镜像与内核缓存。校验文件头与大小、使用 Web Locks 同步、写入元数据到 localStorage、清理旧文件、支持按 release tag 刷新。
- `data-disk.ts`：数据盘后端判断与准备。优先 OPFS，必要时从 IndexedDB 迁移，失败回退 IndexedDB；导入与清除数据盘；后台清理已迁移的旧块。
- `data-worker.ts`：Web Worker 中执行数据盘迁移、OPFS 导入、清理旧块并向主线程回报进度/结果。
- `disk.ts`：`DiskService`。通过 guest 内 shell 命令实现列目录、读写文件、删除、重命名、mkdir、chmod、chown、lsattr/chattr、流式写入/读取、上传下载。ACL 通过部署在 guest `/tmp/.kwfs` 的辅助程序读写扩展属性。
- `guest-config.ts`：读取和保存 guest 内 `~/.webterm/webterm.properties`。
- `host-fs.ts`：把 `FileSystemDirectoryHandle` 适配为 unkernel `Fs`，实现宿主机文件夹的读取、写入、创建、删除、重命名和截断。
- `host-mounts.ts`：宿主机文件夹映射服务。通过 IndexedDB 保存目录句柄与挂载配置，查询和请求浏览器权限，启动后自动挂载，注册 guest `kwmount` 命令并处理挂载状态。
- `audio.ts`：音频设置 localStorage 读写、音量 `SoundSink` 包装。
- `devices.ts`：设备设置 localStorage 读写。
- `machine.ts`：机器配置 localStorage 读写。
- `locale.ts`：语言设置 localStorage 读写，未保存时按浏览器语言检测。
- `wisp.ts`：Wisp 代理地址列表 localStorage 读写、默认服务器、`ws`/`wss` 地址校验。
- `tailscale.ts`：Tailscale/headscale 配置与敏感身份数据（节点状态、auth key、exit node）读写与清理；构建启动 spec；解析登录 URL 与状态校验；记录运行状态并在授权后删除 auth key。
- `browser-keys.ts`：浏览器快捷键选择列表的 localStorage 读写与运行期查询。
- `backup.ts`：导出备份（同步磁盘、导出数据盘、gzip、打包 header 与所有 `webterm.` 前缀 localStorage 配置）；导入备份（停止会话、覆盖数据盘、替换配置后由入口 reload）。
- `pwa.ts`：生产环境注册 Service Worker。

### `src/ui/`

界面组件与交互流程。

- `i18n.ts`：静态 DOM 翻译、语言变化订阅、语言切换弹窗。持久化通过 `initI18n(locale, persist)` 由 `main.ts` 注入，不直接访问存储。
- `boot.ts`：启动屏进度环、阶段文案、日志区、失败重试按钮和结束动画。
- `tabs.ts`：`TerminalTabs`。xterm 实例、终端标签栏、PTY 创建与输出读取、输入转发与修饰键转换、IME 光标键处理、触摸滚动、关闭与重建标签页、复制选中内容。
- `display.ts`：`GraphicsView`。图形面板开合、canvas 尺寸同步、WebGL/帧缓冲绘制、指针/滚轮/键盘输入转发到 guest evdev。
- `files.ts`：磁盘文件管理器。目录导航、预览图片/文本、编辑保存、上传、新建文件夹、重命名、删除、chmod、chown、ACL 与 chattr 表单、冲突确认、操作消息。
- `form.ts`：统一表单控件：`switchField`、`segmentedField`、`sliderField`、`rangeProgress`、`textField`、`textAreaField`、`openDialogForm`。不要在其他面板重复实现控件样式。
- `dialog.ts`：`createDialogHeader(title, hint)`、`bindDialog`（打开动画、ESC/点击关闭）。
- `motion.ts`：基于 animejs 的对话框开合动画与减少动画偏好判断。
- `status.ts`：顶栏状态按钮、音频按钮、Wisp/Tailscale 图标提示、USB 配置入口状态；语言切换时刷新标签。
- `status-panel.ts`：机器状态面板：CPU/JIT/内存/磁盘/网络/外设/系统卡片、每秒刷新、60 秒图表、`/proc/stat` 与 `/proc/meminfo` 采样。
- `machine-panel.ts`：机器配置面板：CPU、内存、JIT、详细日志、自动更新、swap、内核命令行；由 `main.ts` 注入当前配置、自动内存、CPU 限制原因和运行时信息。
- `audio-dialog.ts`：音量滑块、静音按钮、音频状态文案。
- `devices-dialog.ts`：设备开关与麦克风/摄像头授权状态、重试入口。
- `usb-dialog.ts`：WebUSB 设备列表、连接、断开、错误提示。
- `wisp-dialog.ts`：Wisp 代理与 Tailscale/headscale 设置表单。
- `tailscale.ts`：Tailscale 状态图标标题、状态文本、登录链接弹窗。
- `keys.ts`：移动端快捷按键栏、Termux 配置文件编辑弹窗、`CTRL`/`ALT` 一次性修饰输入转换。
- `keyboard-panel.ts`：快捷键设置弹窗，键盘图上的按键点击切换是否交给浏览器处理。
- `host-mounts.ts`：宿主机文件夹设置弹窗，选择文件夹、设置挂载目录与只读模式，查看状态并执行授权、挂载、卸载和移除。

### `public/`

- `kwfs`：ACL 读写辅助程序二进制，源码在 `tools/kwfs.c`。
- `sw.js`：生产 Service Worker，network-first 缓存应用外壳和静态资源。
- `manifest.webmanifest`：PWA 清单。
- `_headers`：生产 COOP/COEP 响应头。
- `fonts/`：终端字体资源与许可。
- `icons/`：PWA 图标与 favicon。

### `tools/` 与 `tests/`

- `tools/kwfs.c`：guest 内 `getxattr` / `setxattr` / `removexattr` 小工具，支持文件管理器 ACL 功能。
- `tests/audio.test.mjs`：音频设置与 PCM 缩放。
- `tests/backup.test.mjs`：备份容器构建与解析错误。
- `tests/browser-keys.test.mjs`：浏览器快捷键键盘布局与选择列表规范化。
- `tests/devices.test.mjs`：设备设置规范化。
- `tests/distro-cache.test.mjs`：缓存元数据校验、文件名、只读块设备读取。
- `tests/domain.test.mjs`：ACL、快捷按键配置、路径工具、Tailscale 校验。
- `tests/host-mounts.test.mjs`：宿主机挂载目录校验与 `host-fs.ts` 读写逻辑。
- `tests/i18n.test.mjs`：语言检测、翻译切换与插值、错误本地化、`index.html` 静态翻译 key 完整性。
- `tests/machine.test.mjs`：机器配置规范化与内存档位。
- 测试通过 `node --test tests/*.test.mjs` 直接加载 `src/domain/*.ts`。Node 直接加载 TS 时相对导入必须带 `.ts` 扩展名，因此 `domain` 中依赖 `i18n.ts` 的文件使用了显式 `.ts` 导入与 `// @ts-expect-error` 注释。

## 启动流程与数据流

### 启动

1. `main.ts` 调用 `initI18n(loadLocale(), saveLocale)`。
2. 创建 `BootScreen`、`GraphicsView`、`initMachinePanel`，绑定顶栏、设置、备份导入、清除数据等事件。
3. `initFiles()` 初始化文件管理器；`initShortcutBar()` 接收发送输入与配置读写回调。
4. `boot()` 加载 Tailscale/Wisp/音频/设备/机器配置。
5. `prepareDataDisk()` 决定数据盘后端并可能迁移旧 IndexedDB 数据到 OPFS，期间更新启动屏进度。
6. `KernelSession.boot()` 打开缓存内核/镜像，优先从 OPFS 缓存启动，失败回退下载最新 release；创建内核与音频/摄像头/麦克风/显示等设备。
7. 初始化 guest 用户为 `term`，按需后台刷新镜像/内核缓存。
8. 创建会话后挂载宿主机文件夹服务：注册 `kwmount` 命令并自动挂载已授权映射。
9. 加载或创建 guest `~/.webterm/webterm.properties`，应用快捷按键配置。
10. `renderReadyStatus()` 启用顶栏按钮，注册各设置/工具对话框入口。
11. `TerminalTabs` 创建并打开首个 shell 标签页。内核退出回调会禁用相关按钮并断开图形显示。

### 输入与终端

- xterm 输入 → `TerminalTabs` → 浏览器快捷键透传判断 → `applyInputModifiers`（快捷栏 CTRL/ALT）→ PTY 写入。被选中的浏览器快捷键不发送到 guest，也不阻止浏览器默认行为。
- PTY 输出 → `TerminalTabs.pumpOutput` → xterm 写入。
- 移动端快捷栏由 `src/ui/keys.ts` 渲染，配置来自 guest 配置文件。

### 图形显示

- guest DRM/KMS 或 GPU 扫描输出 → `KernelSession.drawDisplay` / `displayFrame` → `GraphicsView` canvas。
- 面板打开时转发画布指针、滚轮、键盘事件到 guest evdev。

### 文件管理器

- 所有操作通过 `DiskService` 调用 `KernelSession.exec` / `spawnPipes` 在 guest 内以 root 执行。
- ACL 编解码由 `src/domain/acl.ts` 负责，扩展属性读写由 guest `/tmp/.kwfs` 完成。
- 图片按 blob 预览，文本限制 512 KiB 预览/编辑，二进制文件拒绝编辑。

### 宿主机文件夹

- 设置中的“挂载文件夹”通过 File System Access API 的 `showDirectoryPicker` 选择宿主机目录，目录句柄与挂载配置保存在 IndexedDB `webterm-host-mounts`。
- `HostMountService` 维护权限和挂载状态，挂载前在 guest 中创建目标目录，然后调用 `KernelSession.mount`；`createHostFs` 将目录句柄适配为 unkernel `Fs`，通过 9p 提供读写。
- `kwmount` 由 unkernel `addCommand` 注册到 guest `/run/kw/bin/kwmount`，支持列出、挂载、卸载和帮助。
- 宿主机文件夹映射不进入 `.webterm` 备份；刷新后如权限变为未授权，需要用户在设置中重新授权。

### 备份与恢复

- 导出：同步数据盘 → `KernelSession.exportDataDisk()` → gzip → 收集 `localStorage` 中所有 `webterm.` 前缀项写入 header → 下载 `.webterm`。
- 导入：解析并校验容器 → 停止内核 → 覆盖数据盘 → 删除当前 `webterm.*` 配置并写入备份配置 → 页面 reload。

## 存储与数据位置

### localStorage

- `webterm.wisp`：Wisp 代理地址列表。
- `webterm.tailscale.config`：Tailscale 基本配置。
- `webterm.tailscale`：节点身份、auth key、exit node 等敏感数据。
- `webterm.audio`：音量与静音设置。
- `webterm.devices`：设备开关。
- `webterm.machine`：机器配置。
- `webterm.locale`：界面语言。
- `webterm.browserKeys`：交给浏览器处理的按键 code 列表。
- `distro-cache.v1`：镜像缓存元数据（非 `webterm.` 前缀，不进入备份）。
- `kernel-cache.v1`：内核缓存元数据（非 `webterm.` 前缀，不进入备份）。

### 浏览器文件存储

- 数据盘：优先 OPFS，无法使用时回退 IndexedDB，由 `unkernel` 管理；首次准备时自动迁移旧 IndexedDB 数据盘。
- 镜像缓存：OPFS 目录 `webterm-distro`。
- 内核缓存：OPFS 目录 `webterm-kernel`。
- 宿主机挂载：IndexedDB 数据库 `webterm-host-mounts` 中的目录句柄与挂载配置，不进入 `.webterm` 备份。
- Service Worker 缓存：`webterm-shell-v2`。

### guest 文件

- `~/.webterm/webterm.properties`：Termux 风格快捷按键配置。
- `/tmp/.kwfs`：运行时写入的 ACL 辅助程序。
- `/run/kw/bin/kwmount`：unkernel 提供的宿主机命令入口，用于管理已配置的宿主机文件夹挂载。

## 常见修改入口

### 新增界面文案或翻译

1. 在 `src/domain/i18n.ts` 的 `zh` 与 `en` 中同时添加同 key 文案；`en` 受类型检查约束必须覆盖 `zh`。
2. 动态代码使用 `t("key", { ... })`。
3. `index.html` 静态节点使用 `data-i18n`、`data-i18n-title`、`data-i18n-aria-label`、`data-i18n-placeholder`。
4. 不要把 `data-i18n` 放在运行时会被 JS 改写文本的元素上，静态翻译会在语言切换时覆盖其内容。
5. 常驻界面若需要语言切换即时刷新，注册 `onLocaleChange` 重绘。

### 新增设置项

1. 在对应 `src/domain/` 模块定义字段、默认值和规范化逻辑。
2. 在对应 `src/services/` 模块添加 localStorage 读写，key 使用 `webterm.` 前缀才会被备份收集。
3. 在 `src/main.ts` 加载并通过参数注入内核/界面，保存回调同样由入口传入。
4. 界面使用 `src/ui/form.ts` 的 `switchField` / `segmentedField` / `sliderField` / `textField` / `textAreaField`，并补齐中英文文案。
5. 如涉及内核启动参数，同步更新 `services/kernel.ts` 的 `KernelSession.boot`。

### 新增对话框

1. 在 `index.html` 添加 `<dialog id="...">` 并配置 `data-i18n-aria-label`。
2. 在 `src/ui/` 新模块或现有模块中使用 `bindDialog`、`createDialogHeader(title, hint)`。
3. 表单优先使用 `openDialogForm` 和 `form.ts` 控件；保存/取消按钮由表单统一生成。
4. 在 `main.ts` 绑定入口按钮并注入服务回调；放在设置面板时按需调用 `closeDialog(settingsDialog)`。

### 新增文件操作

1. 在 `src/services/disk.ts` 的 `DiskService` 中添加 guest 命令封装。
2. 需要路径或协议处理时在 `src/domain/` 添加纯函数。
3. 在 `src/ui/files.ts` 的 `#fm-actions`、操作分发与表单中接入，并添加中英文文案。
4. 如新增 ACL/xattr 能力，同步检查 `domain/acl.ts`、`tools/kwfs.c` 和 `public/kwfs`。

### 修改机器配置或内核启动参数

1. 配置模型与校验：`src/domain/machine.ts`。
2. 持久化：`src/services/machine.ts`。
3. 内核启动参数：`src/services/kernel.ts` 的 `KernelSession.boot`。
4. 配置界面：`src/ui/machine-panel.ts`，由 `main.ts` 注入运行时信息和保存回调。
5. 保存配置后重启内核通过页面 reload 完成。

### 修改镜像/内核缓存

- 元数据格式与校验：`src/domain/distro-cache.ts`。
- 下载、校验、锁、清理、刷新：`src/services/distro-cache.ts`。
- 启动时缓存命中/失效/回退逻辑：`src/services/kernel.ts`。
- 缓存更新默认只在 release tag 变化时执行。

### 调试与验证

- 类型检查：`pnpm typecheck`。
- 单元测试：`pnpm test`。
- 构建：`pnpm build`。
- 修改 UI 控件前先阅读 `AGENTS.md`：不使用原生 checkbox 样式和 `<select>`，布尔用 `switchField`，离散用 `segmentedField`，连续值用 `sliderField`，对话框说明放在 `createDialogHeader` 的 hint 中。
