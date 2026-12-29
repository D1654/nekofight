# 猫猫竞技场：运行与联机

## 网页版（推荐）

网页是主要游戏入口。Windows 本地开发需要 .NET 10 SDK，在项目根目录运行：

```powershell
.\Start-Web.ps1
```

脚本会编译并启动网页和 WebSocket 房间中继，浏览器地址为 `http://localhost:8787/`。也可以双击 `Start-Web.bat`。手机玩家可直接打开部署后的 HTTPS 网页，不需要安装 Windows 客户端。

## 房间机制

每个房间最多 8 名玩家。创建房间者是房主，由房主进行权威模拟并广播状态和受击结果；普通玩家通过 WebSocket 发送输入。战斗命中发生在挥爪动画的接触帧，检测实际 Rig 爪尖到对方身体的距离；飞扑也使用接触帧判定。本地练习不生成 AI 对手。

房间数据保存在服务进程内存中，保持单实例运行。房主断线或服务重启会结束房间，玩家需要重新建房。

## 自行部署生产中继

当前公开网页使用的多人中继只是临时测试服务，不是正式生产服务；服务可能变更、重启或停止，不承诺持续可用。不要将其用于重要或敏感数据。由于浏览器客户端必须公开连接目标，静态前端不能把中继地址当作密钥或用来隐藏源站 IP。自行部署生产中继可参考 [`deploy/baota-dotnet/README.md`](deploy/baota-dotnet/README.md)，发布包为 `deploy/neko-arena-dotnet10.zip`。

部署后，玩家在游戏的联机设置中填写：

```text
wss://你的域名/ws
```

朋友打开同一个网页、输入相同中继地址和房间号即可加入。单纯放到静态托管平台只能提供网页文件；多人联机仍须配置 ASP.NET Core 中继服务及支持 WebSocket 的反向代理。

## 桌面版（可选）

仓库仍保留 Windows 原生项目。运行：

```powershell
dotnet run --project windows/CatCursor.csproj -- --arena
```

桌面版操作为 WASD / 方向键移动、鼠标瞄准、左键或 Space 挥爪、右键或 Q 飞扑、Shift 闪避。网页部署和桌面版构建互相独立。
