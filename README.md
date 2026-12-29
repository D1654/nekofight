# 猫猫竞技场 · Neko Arena

一个可直接分享网址游玩的多人在线猫猫战斗游戏。网页端使用连续的 `Pose → Rig → Follower` 动作控制；挥爪只在动画接触帧检测爪尖与对方身体的实际距离。支持手机触控、角色选择、玩具、音效和在线房间。

**在线试玩：**[GitHub Pages](https://d1654.github.io/nekofight/)。这是静态前端体验页；多人功能当前连接的是临时测试中继，不是正式生产服务。测试服务器可能变更、重启或随时停止，请勿用于重要或敏感数据，也不保证持续可用。

## 快速开始（Windows）

需要安装 **.NET 10 SDK**。在项目根目录运行：

```powershell
.\Start-Web.ps1
```

脚本会构建并启动网页与 WebSocket 中继，然后打开 `http://localhost:8787/`。也可以双击 `Start-Web.bat`。第一次运行会还原并编译 .NET 项目；停止服务器可在 PowerShell 窗口按 `Ctrl+C`。

本地练习不会生成 AI 对手。要体验战斗，请在菜单中创建在线房间，再让朋友通过同一个中继地址和房间号加入。

## 操作

| 输入 | 操作 |
|---|---|
| WASD / 方向键 | 移动 |
| 鼠标 | 牵引猫猫跟随 |
| 左键 / Space | 左爪 |
| 右键 / 中键 | 右爪 / 双爪 |
| Q / Shift | 飞扑 / 闪避 |
| M | 喵叫 |
| 手机左侧摇杆、右侧按键 | 移动、挥爪、飞扑和闪避 |

手机浏览器会在首次触控时尝试进入全屏并锁定横屏（以浏览器支持为准）；iPhone 可将网页添加到主屏幕，以独立模式打开。

## 在线部署

网页和房间中继由同一个 ASP.NET Core 服务提供。当前宝塔方案使用 **.NET 10 + systemd + Nginx**，不需要 Docker。仓库中的联网默认值是测试用途，公开网页的前端代码可被任何访客查看；它不是保密配置，也不能保护源站地址：

1. 上传并解压 `deploy/neko-arena-dotnet10.zip`。
2. 服务器安装 ASP.NET Core Runtime 10.0.x，并按 [宝塔部署说明](deploy/baota-dotnet/README.md) 配置 `neko-arena.service`。
3. 按 `deploy/baota-nginx-location.conf.example` 配置 HTTPS 和 `/ws` WebSocket 反向代理。

重新打包：

```powershell
.\Build-BaotaDotnet.ps1
```

房间状态保存在服务进程内存中，请保持单实例；服务重启或房主离线会结束当前房间。端口和房间限制等实现见 [`server/Program.cs`](server/Program.cs)。

## 项目结构

| 路径 | 内容 |
|---|---|
| `web/` | 浏览器游戏、动画引擎、界面与音效 |
| `server/` | ASP.NET Core 静态网页服务和 WebSocket 房间中继 |
| `deploy/baota-dotnet/` | 宝塔 systemd、Nginx 部署文件与说明 |
| `tests/` | 中继和邀请链接的 smoke tests |
| `windows/`, `Sources/`, `Languages/`, `Sounds/` | 桌面版及其原始项目资源 |
| `play.catcursor.space/` | 本地保存的网页参考 `index.html` / `app.js` |
| `reference/cat-cursor-main/` | 本地保留的 Cat Cursor 项目源码参考 |

本仓库保留桌面版项目及参考资料；网页游戏入口是 `web/index.html`，本地联机开发建议使用 `Start-Web.ps1`。

动画动作和网页行为参考 [Cat Cursor 项目](https://github.com/brocketdesign/cat-cursor) 及用户提供的本地网页源码；本仓库保留相应参考副本，便于后续核对与维护。
