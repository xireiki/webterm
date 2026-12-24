<p align="center">
  <img src="public/icons/icon.svg" alt="webterm" width="96">
</p>

<h1 align="center">webterm</h1>

<p align="center">在浏览器中运行的 Alpine Linux 终端。基于 <a href="https://www.npmjs.com/package/unkernel">unkernel</a> 在 WebAssembly 中启动内核，终端界面使用 <a href="https://xtermjs.org/">xterm.js</a>。</p>

<p align="center">简体中文 | <a href="README.en.md">English</a></p>

## 功能

- 浏览器内启动 Alpine 内核，提供完整的 shell 环境
- 多终端标签页，支持新建、切换、关闭
- 移动端底部显示快捷按键
- 终端可访问外部网络（经 Wisp 代理，默认 `wss://wisp.mercurywork.shop/` 和 `wss://wisp.unkernel.dev:6680/`，点击左上角图标打开设置面板后可自定义，保存在浏览器 localStorage）
- 支持加入 Tailscale tailnet（或 headscale）：在设置面板的网络设置中启用，可配置 auth key、登录服务器、主机名、子网路由和 exit node；没有 auth key 时通过登录链接交互登录。节点身份保存在浏览器 localStorage，授权成功后自动删除 auth key
- 数据盘持久化到浏览器 IndexedDB，刷新后保留文件与修改
- 一键清除终端数据并重置磁盘
- 图形化磁盘文件管理器：浏览、预览、编辑文本文件、上传、下载、新建文件夹、重命名、删除
- 文件管理操作：权限（chmod）、所有者（chown）、ACL（Access / Default）、文件属性（chattr）
- 内置内核启动进度环，显示下载、编译、启动等阶段
- 虚拟显示器与 GPU 加速：guest 内可通过 DRM/KMS 输出图形，页面图形面板显示画面，guest GL 使用浏览器 WebGL2 渲染，VA-API 视频解码使用浏览器 WebCodecs
- 支持通过 WebUSB 将 USB 设备透传到 guest（仅 Chromium 系桌面浏览器，HID、存储、音视频等受保护接口类不可用）
- 支持作为 PWA 安装到桌面/主屏幕，离线时可打开应用外壳

## 环境要求

- Node.js
- pnpm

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
- 点击左上角图标打开设置面板，选择“磁盘文件”打开文件管理器，默认进入 `/home/term`。双击文件夹进入，双击文本文件进入编辑；选中文件后可预览、编辑、下载、重命名、修改权限/所有者/ACL/属性或删除，也可在顶部上传文件、新建文件夹、刷新或返回上级目录。
- 文本框支持预览和编辑不超过 512 KiB 的文本文件。
- 设置面板中选择“备份 / 导入”：备份会下载包含浏览器侧配置（Wisp、Tailscale 配置与节点身份、auth key 等）和完整终端数据盘的 `.webterm` 文件；导入会用备份文件整体覆盖当前配置与数据盘并重新加载页面。备份文件包含敏感凭据，请妥善保管。
- 在设置面板中选择“清除数据”可清除终端数据，将删除磁盘中保存的文件与修改并重新加载页面，无法恢复。
- 在设置面板中选择“网络”打开网络设置：可修改 Wisp 代理，或启用 Tailscale 并配置登录服务器、auth key、主机名、子网路由与 exit node。没有 auth key 时会弹出登录链接；设置面板中的网络项会显示 Tailscale 连接状态。保存设置会重新加载页面并重启内核；清除浏览器站点数据或点击“清除终端数据”不会清除 Tailscale 配置与节点身份，可在网络设置中勾选“忘记此设备”清除。
- 在设置面板中点击“显示器”切换图形面板。guest 内运行图形程序或 `mpv --vo=drm 文件.mp4` 后画面显示在面板中；键盘输入仍通过终端发送。若需 VA-API 硬件解码，可在 guest 安装 `libva`、`libva-utils` 和 Mesa 相关包后用 `vainfo` 查看可用配置，再给 mpv 加 `--hwdec=vaapi`。浏览器不支持 WebGL2 时会退回逐帧读取显示缓冲，帧率较低。
- 在设置面板中点击“USB 设备”打开 USB 设备面板：点击“连接 USB 设备”并在浏览器弹窗中选择设备，guest 内可用 `lsusb`、`adb`、`/dev/ttyUSB0` 等访问；设备断开后会自动从端口移除。受 WebUSB 限制，U 盘、键鼠、摄像头、声卡等受保护接口类设备不会透传到 guest；Firefox、Safari 等非 Chromium 浏览器不支持 WebUSB，按钮会被禁用。
- 移动端底部显示 Termux 风格快捷按键，键位由 guest 内的 `~/.webterm/webterm.properties` 配置，格式与 Termux 的 `extra-keys` 相同：

  ```
  extra-keys = [['ESC','/','-','HOME','UP','END','PGUP'],
                ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]
  ```

  支持键名 `ESC` `TAB` `ENTER` `BACKSPACE` `HOME` `END` `PGUP` `PGDN` `UP` `DOWN` `LEFT` `RIGHT`、修饰键 `CTRL` `ALT` 及任意单字符，字符串可用单引号或双引号，`#` 开头为注释，`extra-keys` 可跨多行书写，未知属性忽略；未配置时使用默认键位。在设置面板中点击“快捷按键”可编辑并立即生效，在终端或文件管理器中修改后刷新页面生效。

## 目录结构

```
index.html        页面结构与启动样式
src/
  main.ts         入口：组装服务与界面，处理启动、状态和生命周期
  style.css       界面样式
  domain/         纯领域逻辑：路径、格式化、ACL 编解码、快捷按键配置
  services/       基础设施：内核生命周期、磁盘访问、客户机配置、Wisp、PWA
  ui/             界面：启动屏、终端标签页、快捷按键、文件管理器、表单和状态栏
public/
  kwfs            ACL 辅助程序（由 tools/kwfs.c 构建）
  manifest.webmanifest  PWA 清单
  sw.js           Service Worker，离线缓存应用外壳
  icons/          PWA 图标
tools/kwfs.c      getxattr / setxattr / removexattr 辅助工具源码
tests/            领域逻辑单元测试
```

## 数据与存储

终端数据盘以数据磁盘形式持久化在浏览器的 IndexedDB 中，仅保存在当前浏览器。清除浏览器站点数据或使用页面中的清除数据按钮都会丢失终端磁盘内容。

`public/kwfs` 由 `tools/kwfs.c` 编译，用于在 guest 内读写扩展属性，以支持文件管理器中的 ACL 功能。

Alpine 镜像不随仓库分发，页面启动时通过 `https://gh-proxy.org` 从 [unkernel](https://github.com/pithings/unkernel) 最新 release 下载。可通过 `.env` 中的 `VITE_GH_PROXY` 和 `VITE_UNKERNEL_RELEASE_TAG` 覆盖下载代理与镜像版本，见 `.env.example`。Service Worker 会缓存静态资源以支持离线打开页面，但离线时仍无法下载镜像启动内核。

## 鸣谢

感谢以下开源项目：

- [unkernel](https://github.com/pithings/unkernel)：WebAssembly 内核与运行时
- [xterm.js](https://xtermjs.org/)（含 `addon-fit`、`addon-image`）：终端界面
- [Alpine Linux](https://alpinelinux.org/)：客户机系统镜像

## 开源协议

本项目采用 [GPL-3.0](LICENSE) 协议开源。
