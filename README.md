# webterm

在浏览器中运行的 Alpine Linux 终端。基于 [unkernel](https://www.npmjs.com/package/unkernel) 在 WebAssembly 中启动内核，终端界面使用 [xterm.js](https://xtermjs.org/)。

## 功能

- 浏览器内启动 Alpine 内核，提供完整的 shell 环境
- 多终端标签页，支持新建、切换、关闭
- 终端可访问外部网络（经 Wisp 代理，默认 `wss://wisp.mercurywork.shop/` 和 `wss://wisp.unkernel.dev:6680/`，点击状态栏地球图标可自定义，保存在浏览器 localStorage）
- 数据盘持久化到浏览器 IndexedDB，刷新后保留文件与修改
- 一键清除终端数据并重置磁盘
- 图形化磁盘文件管理器：浏览、预览、编辑文本文件、上传、下载、新建文件夹、重命名、删除
- 文件管理操作：权限（chmod）、所有者（chown）、ACL（Access / Default）、文件属性（chattr）
- 内置内核启动进度环，显示下载、编译、启动等阶段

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

## 使用说明

打开页面后会自动下载并启动内核，完成后进入终端，默认用户为 `term`。`root` 和 `term` 用户的密码均为 `term`。

- 点击顶栏的 `+` 新建终端标签页，点击标签上的 `×` 关闭。
- 点击顶栏的磁盘图标打开文件管理器，默认进入 `/home/term`。双击文件夹进入，双击文本文件进入编辑；选中文件后可预览、编辑、下载、重命名、修改权限/所有者/ACL/属性或删除，也可在顶部上传文件、新建文件夹、刷新或返回上级目录。
- 文本框支持预览和编辑不超过 512 KiB 的文本文件。
- 点击顶栏的垃圾桶图标可清除终端数据，将删除磁盘中保存的文件与修改并重新加载页面，无法恢复。

## 目录结构

```
index.html        页面结构与启动样式
src/main.ts       内核启动、终端标签页、状态栏
src/files.ts      图形化文件管理器
src/style.css     界面样式
public/
  kwfs            ACL 辅助程序（由 tools/kwfs.c 构建）
tools/kwfs.c      getxattr / setxattr / removexattr 辅助工具源码
```

## 数据与存储

终端数据盘以数据磁盘形式持久化在浏览器的 IndexedDB 中，仅保存在当前浏览器。清除浏览器站点数据或使用页面中的清除数据按钮都会丢失终端磁盘内容。

`public/kwfs` 由 `tools/kwfs.c` 编译，用于在 guest 内读写扩展属性，以支持文件管理器中的 ACL 功能。

Alpine 镜像不随仓库分发，页面启动时通过 `https://gh-proxy.org` 从 [unkernel](https://github.com/pithings/unkernel) 最新 release 下载。
