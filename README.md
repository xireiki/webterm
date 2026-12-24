<p align="center">
  <img src="public/icons/icon.svg" alt="webterm" width="96">
</p>

<h1 align="center">webterm</h1>

<p align="center">在浏览器中运行的 Alpine Linux 终端。基于 <a href="https://www.npmjs.com/package/unkernel">unkernel</a> 在 WebAssembly 中启动内核，终端界面使用 <a href="https://xtermjs.org/">xterm.js</a>。</p>

<p align="center">简体中文 | <a href="README.en.md">English</a></p>

## 功能

- 浏览器内启动 Alpine 内核，提供完整的 shell 环境
- 多终端标签页，支持新建、切换、关闭；终端支持内联图片、Unicode 11 宽度、WebGL 渲染和内置 Nerd Font
- 移动端底部显示可配置的 Termux 风格快捷按键
- 终端可访问外部网络（经 Wisp 代理，默认 `wss://wisp.mercurywork.shop/`，可配置多个地址，保存在浏览器 localStorage）
- 支持加入 Tailscale tailnet（或 headscale）：可配置登录服务器、服务器公钥、auth key、主机名、exit node 和接受子网路由；没有 auth key 时通过登录链接交互登录。配置和节点身份保存在浏览器 localStorage，授权成功后自动删除 auth key
- 数据盘持久化到浏览器 OPFS，OPFS 不可用时回退到 IndexedDB，并自动迁移旧 IndexedDB 数据盘，刷新后保留文件与修改
- 镜像与内核缓存到 OPFS，支持在机器配置中开启按 release tag 自动更新，已缓存时可离线启动
- 导出和导入包含浏览器侧配置与完整数据盘的 `.webterm` 备份
- 一键清除终端数据并重置磁盘
- 图形化磁盘文件管理器：浏览、图片与文本预览、编辑文本文件、上传、下载、新建文件夹、重命名、删除
- 文件管理操作：权限（chmod）、所有者（chown）、ACL（Access / Default）、文件属性（chattr）
- 内置内核启动进度环，显示下载、编译、启动等阶段
- 机器配置：CPU 数量、内存、JIT、详细启动日志、自动更新、交换空间和内核命令行
- 机器状态面板：CPU、JIT、内存、存储、网络、外设和系统指标，以及最近 60 秒图表
- 音频播放与音量、静音控制；支持麦克风和摄像头设备开关与授权状态
- 虚拟显示器与 GPU 加速：guest 内可通过 DRM/KMS 输出图形，页面图形面板显示画面并转发键盘、鼠标和滚轮输入；guest GL 使用浏览器 WebGL2 渲染，VA-API 视频解码使用浏览器 WebCodecs；可在设备设置中开关显示、WebGL、Vulkan、声音、麦克风和摄像头
- 支持通过 WebUSB 将 USB 设备透传到 guest（仅 Chromium 系浏览器，HID、存储、音视频等受保护接口类不可用）
- 支持中英文界面切换，以及选择哪些浏览器快捷键交给浏览器处理
- 支持作为 PWA 安装到桌面/主屏幕，离线时可打开应用外壳

## 环境要求

- Node.js
- pnpm
- 现代浏览器。多 CPU 需要跨源隔离页面（HTTPS 或 localhost），开发/预览服务器和 `public/_headers` 已配置 COOP/COEP；WebUSB 仅 Chromium 系浏览器支持

## 安装与运行

```sh
pnpm install
pnpm dev
```

构建生产版本：

```sh
pnpm build
```

本地预览构建产物：

```sh
pnpm preview
```

类型检查：

```sh
pnpm typecheck
```

运行单元测试：

```sh
pnpm test
```

## 使用说明

打开页面后会自动下载并启动内核，完成后进入终端，默认用户为 `term`。`root` 和 `term` 用户的密码均为 `term`。

- 点击顶栏的 `+` 新建终端标签页，点击标签上的 `×` 关闭。
- 点击顶栏的状态按钮打开机器状态面板，查看 CPU、JIT、内存、存储、网络、外设和系统指标及最近 60 秒图表。
- 点击左上角图标打开设置面板，可进入机器配置、磁盘文件、语言、网络、音频、USB 设备、设备、显示器、快捷键、快捷按键、备份 / 导入、清除数据、关于等入口；设置面板标题栏右侧提供 GitHub 项目链接。
- 点击“磁盘文件”打开文件管理器，默认进入 `/home/term`。双击文件夹进入，双击文本文件进入编辑；选中文件后可预览、编辑、下载、重命名、修改权限/所有者/ACL/属性或删除，也可在顶部上传文件、新建文件夹、刷新或返回上级目录。
- 支持预览常见图片文件（png、jpg、jpeg、gif、webp、bmp、ico、svg、avif，最大 10 MiB）；文本框支持预览和编辑不超过 512 KiB 的文本文件，二进制文件、图片和过大文件不可编辑。
- 在设置面板中选择“机器”打开机器配置：可设置 CPU 数量、内存、JIT、详细启动日志、自动更新内核和镜像、交换空间和内核命令行。修改会立即保存，点击“重启内核”重新加载页面后生效；多 CPU 需要跨源隔离页面，否则会回退为 1 个 CPU。
- 在设置面板中选择“语言”切换中文或 English，修改立即生效并保存到当前浏览器；未保存时按浏览器语言检测。
- 在设置面板中选择“网络”打开网络设置：Wisp 代理地址每行一个，留空恢复默认；可启用 Tailscale 并配置登录服务器、服务器公钥（headscale）、auth key、主机名、exit node、接受子网路由和“忘记此设备”。没有 auth key 时登录链接会弹出，也可在网络设置中打开；设置面板中的网络项会显示 Tailscale 连接状态。保存设置会重新加载页面并重启内核；清除终端数据不会清除 Tailscale 配置与节点身份，但清除浏览器站点数据会清除包括 Tailscale 配置与节点身份在内的所有本地数据。
- 在设置面板中选择“音频”打开音量滑块和静音控制；顶栏音频按钮可开始播放音频或切换静音。修改立即生效并保存到当前浏览器。
- 在设置面板中点击“USB 设备”打开 USB 设备面板：点击“连接 USB 设备”并在浏览器弹窗中选择设备，guest 内可用 `lsusb`、`adb`、`/dev/ttyUSB0` 等访问；设备断开后会自动从端口移除，也可在面板中手动断开。受 WebUSB 限制，U 盘、键鼠、摄像头、声卡等受保护接口类设备不会透传到 guest；Firefox、Safari 等非 Chromium 浏览器不支持 WebUSB，按钮会被禁用。
- 在设置面板中选择“设备”开关显示、WebGL、Vulkan、声音、麦克风和摄像头。缺少的浏览器权限会在 guest 首次使用设备时请求，面板中显示麦克风和摄像头状态并可重试授权；修改立即保存，点击“重启内核”后生效。
- 在设置面板中点击“显示器”切换图形面板。guest 内运行图形程序或 `mpv --vo=drm 文件.mp4` 后画面显示在面板中；点击画布后，键盘、鼠标和滚轮输入会转发到 guest evdev（设置为浏览器快捷键的按键除外）。若需 VA-API 硬件解码，可在 guest 安装 `libva`、`libva-utils` 和 Mesa 相关包后用 `vainfo` 查看可用配置，再给 mpv 加 `--hwdec=vaapi`。浏览器不支持 WebGL2 时会退回逐帧读取显示缓冲，帧率较低。
- 在设置面板中点击“快捷键”打开键盘图，点击按键可将其交给浏览器处理，再次点击恢复发送到终端；选择保存在当前浏览器。
- 在设置面板中点击“快捷按键”编辑 `~/.webterm/webterm.properties`，配置移动端底部显示的 Termux 风格快捷按键，格式与 Termux 的 `extra-keys` 相同：

  ```
  extra-keys = [['ESC','/','-','HOME','UP','END','PGUP'],
                ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]
  ```

  支持键名 `ESC` `TAB` `ENTER` `BACKSPACE` `HOME` `END` `PGUP` `PGDN` `UP` `DOWN` `LEFT` `RIGHT`、修饰键 `CTRL` `ALT` 及任意单字符，字符串可用单引号或双引号，`#` 开头为注释，`extra-keys` 可跨多行书写，未知属性忽略；未配置时使用默认键位。在设置面板中编辑保存后立即生效，在终端或文件管理器中修改后刷新页面生效。
- 在设置面板中选择“备份 / 导入”：备份会下载包含所有 `webterm.*` 浏览器侧配置（Wisp、Tailscale 配置与节点身份、auth key、音频、设备、机器配置、界面语言、快捷键等）和完整终端数据盘的 `.webterm` 文件；导入会确认后用备份文件整体覆盖当前配置与数据盘并重新加载页面。备份文件包含敏感凭据，请妥善保管。
- 在设置面板中选择“清除数据”会清除终端数据，将重置数据盘（OPFS 和 IndexedDB）中保存的文件与修改并重新加载页面，无法恢复；浏览器侧设置与镜像/内核缓存不会被清除。

## 目录结构

```
index.html        页面结构与启动样式
vite.config.ts    Vite 构建配置与 COOP/COEP 响应头
src/
  main.ts         入口：组装服务与界面，处理启动、状态和生命周期
  style.css       界面样式
  domain/         纯领域逻辑：ACL、音频、备份格式、浏览器快捷键、设备、镜像缓存、格式化、i18n、快捷按键、机器配置、路径
  services/       基础设施：内核生命周期、数据盘、磁盘访问、客户机配置、Wisp、Tailscale、镜像/内核缓存、音频、设备、机器配置、备份、语言、PWA
  ui/             界面：启动屏、终端标签页、快捷按键、文件管理器、图形显示、机器配置、状态面板、表单、i18n 及各对话框
public/
  kwfs            ACL 辅助程序（由 tools/kwfs.c 构建）
  manifest.webmanifest  PWA 清单
  sw.js           Service Worker，缓存应用外壳与静态资源
  _headers        生产环境 COOP/COEP 响应头
  fonts/          终端内置字体与许可
  icons/          PWA 图标
tools/kwfs.c      getxattr / setxattr / removexattr 辅助工具源码
tests/            单元测试（node --test）
```

## 数据与存储

终端数据盘以数据磁盘形式持久化在浏览器中，优先使用 OPFS，OPFS 不可用时回退到 IndexedDB；首次准备时会自动迁移旧的 IndexedDB 数据盘并后台清理旧数据块。数据盘仅保存在当前浏览器，清除浏览器站点数据或使用页面中的清除数据按钮都会丢失终端磁盘内容。

浏览器侧设置保存在 localStorage，键名均以 `webterm.` 开头，因此会进入备份；镜像与内核缓存元数据也保存在 localStorage，但使用独立键名，不进入备份。

`public/kwfs` 由 `tools/kwfs.c` 编译，用于在 guest 内读写扩展属性，以支持文件管理器中的 ACL 功能。

Alpine 镜像不随仓库分发。首次启动或缓存失效时，页面解析 [unkernel](https://github.com/pithings/unkernel) 最新 release，并通过 `https://gh-proxy.org` 下载镜像与内核，缓存到浏览器 OPFS（`webterm-distro`、`webterm-kernel`）；之后启动优先使用本地缓存。在机器配置中启用“自动更新内核和镜像”后，会在后台检查 release，并在 tag 变化时刷新缓存。可通过 `.env` 中的 `VITE_GH_PROXY` 和 `VITE_UNKERNEL_RELEASE_TAG` 覆盖下载代理与镜像版本，见 `.env.example`。Service Worker 会缓存静态资源以支持离线打开页面；已缓存镜像和内核时可离线启动，否则离线时无法下载镜像启动内核。

## 鸣谢

感谢以下开源项目：

- [unkernel](https://github.com/pithings/unkernel)：WebAssembly 内核与运行时
- [xterm.js](https://xtermjs.org/)（含 `addon-fit`、`addon-image`、`addon-unicode11`、`addon-webgl`）：终端界面
- [animejs](https://animejs.com/)：对话框与启动屏动画
- [Nerd Fonts](https://www.nerdfonts.com/)：终端内置 JetBrains Mono Nerd Font
- [Alpine Linux](https://alpinelinux.org/)：客户机系统镜像

## 开源协议

本项目采用 [GPL-3.0](LICENSE) 协议开源。
