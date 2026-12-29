# 宝塔 .NET 10 部署

`neko-arena-dotnet10.zip` 是 framework-dependent 的 Linux 通用 .NET 发布包。宝塔服务器必须有 **ASP.NET Core Runtime 10.0.x**（不仅是 ASP.NET Framework）。程序同时提供游戏页面和 `/ws` 联机中继。

## 1. 确认 .NET Runtime

在宝塔终端运行：

```bash
dotnet --list-runtimes
```

应出现 `Microsoft.AspNetCore.App 10.0.x`。如果只有 SDK 版本或没有这一项，请先通过宝塔安装 ASP.NET Core Runtime 10，再继续。

## 2. 上传并运行

在宝塔文件管理器将 ZIP 上传并解压到 `/www/wwwroot/neko`（确保 `CatCursorRooms.dll` 直接位于该目录，不要多套一层文件夹）。如果你使用其他目录，后续命令和 systemd 文件里的目录也要同步修改。然后在宝塔终端执行：

```bash
chown -R www:www /www/wwwroot/neko
```

服务文件中的目录和 dotnet 路径要与服务器一致。当前服务器示例为 `/www/wwwroot/neko` 和 `/www/server/dotnet/10.0.100/dotnet`；其他环境可用 `command -v dotnet` 查询 dotnet 路径。把 ZIP 内 `neko-arena.service` 复制为 `/etc/systemd/system/neko-arena.service`，然后执行：

```bash
systemctl daemon-reload
systemctl enable --now neko-arena
systemctl status neko-arena --no-pager
curl -fsS http://127.0.0.1:8787/health
```

健康接口应返回 `{"ok":true,"service":"cat-cursor-rooms"}`。查看日志：

```bash
journalctl -u neko-arena -n 100 --no-pager
```

## 3. 域名与 WebSocket

在宝塔添加你自己的游戏域名并配置 HTTPS。把 `baota-nginx-location.conf.example` 中的两个 `location` 块放进对应的 HTTPS `server {}`，然后重载 Nginx。网页与 `/ws` 同域访问，浏览器会自动使用 `wss://`。

若使用 CDN 或代理服务，需配置 WebSocket 支持并按该服务的说明保护源站；不要把应用端口 8787 暴露到公网。仓库中的当前联网默认地址只是公开的测试配置，不能用作隐藏服务器地址的方式。

## 更新

本地重新执行 `Build-BaotaDotnet.ps1` 生成新 ZIP；上传到相同目录覆盖旧文件，再执行：

```bash
chown -R www:www /www/wwwroot/neko
systemctl restart neko-arena
```

游戏房间保存在单个服务进程内存中，请保持服务单实例。重启或房主断线会结束房间。
