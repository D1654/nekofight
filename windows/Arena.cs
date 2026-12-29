using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;

/// A small arena built on Cat Cursor's real Animator/Rig/Renderer pipeline.
/// The drawing, proportions, colours and poses all come from the original cat engine.
sealed class Arena : Window
{
    const double CatW = Rig.CanvasW, CatH = Rig.CanvasH, BaseX = Rig.OriginX, BaseY = 162;
    readonly Canvas field = new Canvas();
    readonly Dictionary<string, Fighter> cats = new Dictionary<string, Fighter>();
    readonly HashSet<Key> down = new HashSet<Key>();
    readonly DispatcherTimer timer = new DispatcherTimer(DispatcherPriority.Render);
    readonly Task<Renderer> rendererWarmup = Task.Run(() => Renderer.Shared);
    readonly TextBlock status = new TextBlock();
    readonly TextBlock score = new TextBlock();
    readonly TextBlock clock = new TextBlock();
    readonly TextBlock abilities = new TextBlock();
    readonly TextBlock rosterCount = new TextBlock();
    readonly StackPanel roster = new StackPanel();
    readonly TextBlock message = new TextBlock();
    readonly TextBox relayAddressBox = new TextBox { Text = "ws://127.0.0.1:8787/ws" };
    readonly TextBox roomCodeBox = new TextBox();
    readonly TextBlock roomStatus = new TextBlock();
    readonly Ellipse objectiveRing = new Ellipse { IsHitTestVisible = false, Fill = Brushes.Transparent, Stroke = Brush("#e2bd72"), StrokeThickness = 3, StrokeDashArray = new DoubleCollection { 3, 4 } };
    readonly TextBlock objectiveLabel = new TextBlock { IsHitTestVisible = false, FontSize = 9, FontWeight = FontWeights.Bold, Foreground = Brush("#96794a"), TextAlignment = TextAlignment.Center };
    readonly Border rendererLoading = new Border { IsHitTestVisible = false, Padding = new Thickness(14, 8, 14, 8), CornerRadius = new CornerRadius(10), Background = new SolidColorBrush(Color.FromArgb(235, 255, 254, 248)), Child = new TextBlock { Text = "正在加载原版猫猫动作…", FontSize = 9, FontWeight = FontWeights.SemiBold, Foreground = Brush("#829486") } };
    Button roomCreateButton, roomJoinButton, roomLeaveButton;
    readonly StopwatchWatch watch = new StopwatchWatch();
    readonly Random random = new Random();
    static readonly SolidColorBrush HpGreenBrush = Brush("#77ad78");
    static readonly SolidColorBrush HpRedBrush = Brush("#e8897b");
    ArenaRoomClient roomClient;
    string ownNetId, roomCode = "";
    bool online, roomHost;
    bool connecting;
    double connectTimer;
    double inputSendTimer, stateSendTimer;
    bool pendingAttack, pendingPounce, pendingDash;
    Point mouse;
    double gameTime;
    double lastUi;
    double uiTimer;
    // The original renderer performs a synchronous GPU readback for each cat. Keep
    // simulation/input at 60 Hz, but cap the expensive visual pass at 30 Hz.
    double renderTimer = 1.0 / 30.0;
    bool closing;
    string objectiveOwner;
    bool objectiveContested;
    string objectiveVisualKey;
    double objectiveTick;
    double objectiveMessageTimer;

    sealed class Fighter : IDisposable
    {
        public readonly string Id;
        public string Name;
        public readonly Animator Anim = new Animator();
        public readonly Style Skin;
        public readonly bool Bot;
        public bool NetControlled;
        public readonly Surface Surface = new Surface((int)CatW, (int)CatH);
        public readonly WriteableBitmap Bitmap = new WriteableBitmap((int)CatW, (int)CatH, 96, 96, PixelFormats.Pbgra32, null);
        public readonly byte[] Pixels = new byte[(int)CatW * (int)CatH * 4];
        public readonly Image Image = new Image { Width = CatW, Height = CatH, IsHitTestVisible = false, SnapsToDevicePixels = true };
        public readonly Border NamePlate = new Border { Padding = new Thickness(8, 3, 8, 3), CornerRadius = new CornerRadius(8), Background = new SolidColorBrush(Color.FromArgb(238, 255, 254, 247)), IsHitTestVisible = false };
        public readonly TextBlock Label = new TextBlock { FontSize = 11, FontWeight = FontWeights.SemiBold, Foreground = Brush("#43584c") };
        public readonly Border BarBack = new Border { Width = 42, Height = 4, CornerRadius = new CornerRadius(3), Background = Brush("#dce8dc"), IsHitTestVisible = false };
        public readonly Border Bar = new Border { Height = 4, CornerRadius = new CornerRadius(3), Background = Brush("#76ae79"), HorizontalAlignment = HorizontalAlignment.Left, IsHitTestVisible = false };
        public readonly Canvas HpCanvas = new Canvas { Width = 42, Height = 4, IsHitTestVisible = false };
        public double X, Y, Aim = -Math.PI / 2, Vx, Vy;
        public double TargetX, TargetY;
        public bool HasTarget;
        public int StyleIndex;
        public double Hp = 100, AttackCd, DashCd, PounceCd, DashTime, RespawnTime, BotThink, Flash, AttackTime, HitTime;
        public bool StrongAttack;
        public int KOs, Score;
        public bool MovePressed;
        public string RenderedLabel;
        public bool NameMeasured;
        public bool? LowHpVisual;
        public double RenderedHp = -1;

        public Fighter(string id, string name, int style, double x, double y, bool bot)
        {
            Id = id; Name = name; StyleIndex = style % global::Style.Builtins.Length; Skin = global::Style.Builtins[StyleIndex].Copy(); Bot = bot; X = TargetX = x; Y = TargetY = y;
            Image.Source = Bitmap;
            Label.Text = name;
            HpCanvas.Children.Add(BarBack); HpCanvas.Children.Add(Bar);
            NamePlate.Child = Label;
        }
        public void Dispose() => Surface.Dispose();
    }

    static SolidColorBrush Brush(string colour)
    {
        var c = (Color)ColorConverter.ConvertFromString(colour);
        var b = new SolidColorBrush(c); b.Freeze(); return b;
    }

    sealed class StopwatchWatch
    {
        readonly System.Diagnostics.Stopwatch timer = System.Diagnostics.Stopwatch.StartNew();
        public double Seconds => timer.Elapsed.TotalSeconds;
    }

    public Arena()
    {
        Title = "Cat Cursor · Paw Battle";
        Width = 1240; Height = 790; MinWidth = 960; MinHeight = 640;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = Brush("#f3f4ec");
        FontFamily = new FontFamily("Segoe UI");
        BuildUi();
        AddCat("you", "Marmalade", 1, false);
        AddCat("bot-1", "Mochi", 2, true);
        AddCat("bot-2", "Midnight", 0, true);
        SizeChanged += (s, e) => { CenterInitial(); };
        Loaded += (s, e) => { CenterInitial(); Focus(); lastUi = watch.Seconds; timer.Start(); };
        Closed += (s, e) => { closing = true; timer.Stop(); DisconnectRoom(false); foreach (var c in cats.Values) c.Dispose(); };
        PreviewKeyDown += OnArenaKeyDown;
        PreviewKeyUp += OnArenaKeyUp;
        field.MouseMove += (s, e) => { mouse = e.GetPosition(field); UpdateAim(); };
        field.MouseDown += (s, e) => { Focus(); mouse = e.GetPosition(field); UpdateAim(); if (e.ChangedButton == MouseButton.Left) LocalAttack(false); else if (e.ChangedButton == MouseButton.Right) LocalPounce(); e.Handled = true; };
        timer.Interval = TimeSpan.FromMilliseconds(16);
        timer.Tick += Tick;
    }

    void BuildUi()
    {
        var root = new DockPanel { LastChildFill = true, Margin = new Thickness(28, 20, 28, 20) };
        Content = root;
        var header = new Grid { Height = 52, Margin = new Thickness(1, 0, 1, 16) };
        header.ColumnDefinitions.Add(new ColumnDefinition()); header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var titleStack = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        titleStack.Children.Add(new Border { Width = 32, Height = 32, CornerRadius = new CornerRadius(11), Background = Brush("#568761"), Child = new TextBlock { Text = "✦", Foreground = Brush("#fff0be"), FontSize = 20, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center } });
        var titleColumn = new StackPanel { Margin = new Thickness(10, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
        titleColumn.Children.Add(new TextBlock { Text = "CAT CURSOR  /  PAW BATTLE", FontSize = 14, FontWeight = FontWeights.Bold, Foreground = Brush("#31453b") });
        titleColumn.Children.Add(new TextBlock { Text = "用原版 Cat Cursor 小猫动作引擎做的一场友谊赛", FontSize = 10, Foreground = Brush("#87958a"), Margin = new Thickness(0, 2, 0, 0) });
        titleStack.Children.Add(titleColumn);
        header.Children.Add(titleStack);
        var onlinePill = new Border { Padding = new Thickness(11, 6, 11, 6), CornerRadius = new CornerRadius(16), Background = Brush("#e6eee1"), VerticalAlignment = VerticalAlignment.Center, Child = status };
        status.Text = "●  本地练习"; status.FontSize = 10; status.FontWeight = FontWeights.SemiBold; status.Foreground = Brush("#5e8a63");
        Grid.SetColumn(onlinePill, 1); header.Children.Add(onlinePill);
        DockPanel.SetDock(header, Dock.Top); root.Children.Add(header);

        var columns = new Grid();
        columns.ColumnDefinitions.Add(new ColumnDefinition());
        columns.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(250) });
        root.Children.Add(columns);

        var gameCard = new Border { Background = Brush("#fffef9"), CornerRadius = new CornerRadius(18), Padding = new Thickness(5), Margin = new Thickness(0, 0, 16, 0), Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 22, ShadowDepth = 5, Opacity = .08, Color = Colors.DarkSlateGray } };
        Grid.SetColumn(gameCard, 0); columns.Children.Add(gameCard);
        var gameLayout = new DockPanel(); gameCard.Child = gameLayout;
        var gameHead = new Grid { Height = 36, Margin = new Thickness(13, 0, 13, 0) };
        gameHead.ColumnDefinitions.Add(new ColumnDefinition()); gameHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var leftHead = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        leftHead.Children.Add(new Ellipse { Width = 6, Height = 6, Fill = Brush("#77b47b"), Margin = new Thickness(0, 0, 7, 0) });
        leftHead.Children.Add(new TextBlock { Text = "游乐园中央竞技场", Foreground = Brush("#718277"), FontSize = 10, FontWeight = FontWeights.SemiBold });
        gameHead.Children.Add(leftHead);
        var hud = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        score.Text = "得分  0"; score.FontSize = 9; score.FontWeight = FontWeights.SemiBold; score.Foreground = Brush("#718a72");
        abilities.Text = "爪击 READY  ·  飞扑 READY  ·  闪避 READY"; abilities.FontSize = 8; abilities.Foreground = Brush("#87998a"); abilities.Margin = new Thickness(16, 0, 0, 0);
        clock.Text = "00:00"; clock.FontSize = 10; clock.FontWeight = FontWeights.Bold; clock.Foreground = Brush("#708274"); clock.Margin = new Thickness(12, 0, 0, 0);
        hud.Children.Add(score); hud.Children.Add(abilities); hud.Children.Add(clock); Grid.SetColumn(hud, 1); gameHead.Children.Add(hud);
        DockPanel.SetDock(gameHead, Dock.Top); gameLayout.Children.Add(gameHead);
        field.Background = Brush("#d8eee0"); field.ClipToBounds = true;
        field.SizeChanged += (s, e) => DrawArenaDecor();
        var gameFoot = new Grid { Height = 38, Margin = new Thickness(13, 0, 13, 0) };
        gameFoot.ColumnDefinitions.Add(new ColumnDefinition()); gameFoot.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        gameFoot.Children.Add(new TextBlock { Text = "WASD 移动 · 鼠标瞄准 · Space/点击挥爪 · Q 飞扑 · Shift 闪避", FontSize = 9, Foreground = Brush("#8c998e"), VerticalAlignment = VerticalAlignment.Center });
        var restart = Button("↻ 重新开始", "#f1f4e9", "#68816c"); restart.Click += (s, e) => Reset(); Grid.SetColumn(restart, 1); gameFoot.Children.Add(restart);
        DockPanel.SetDock(gameFoot, Dock.Bottom); gameLayout.Children.Add(gameFoot);
        gameLayout.Children.Add(field); // LastChildFill must be the arena, not the footer.

        var side = new StackPanel { Margin = new Thickness(0, 0, 0, 0) }; Grid.SetColumn(side, 1); columns.Children.Add(side);
        var roomPanel = new StackPanel();
        roomPanel.Children.Add(new TextBlock { Text = "ONLINE PAW PARTY", FontSize = 8, FontWeight = FontWeights.Bold, Foreground = Brush("#91a38d") });
        roomPanel.Children.Add(new TextBlock { Text = "叫上猫友一起玩", FontSize = 17, FontWeight = FontWeights.Bold, Foreground = Brush("#33483d"), Margin = new Thickness(0, 4, 0, 3) });
        roomPanel.Children.Add(new TextBlock { Text = "输入房间服务器地址。房主创建房间后，把房间号发给好友。", FontSize = 9, Foreground = Brush("#8d9a8f"), TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 8) });
        roomPanel.Children.Add(new TextBlock { Text = "中继服务器", FontSize = 8, Foreground = Brush("#8d9a8f"), Margin = new Thickness(0, 0, 0, 3) });
        relayAddressBox.Height = 29; relayAddressBox.Padding = new Thickness(7, 5, 7, 5); relayAddressBox.FontSize = 9; relayAddressBox.Foreground = Brush("#53675a"); relayAddressBox.Background = Brush("#fcfcf8"); relayAddressBox.BorderBrush = Brush("#e5e9df"); relayAddressBox.BorderThickness = new Thickness(1); relayAddressBox.Margin = new Thickness(0, 0, 0, 7);
        roomPanel.Children.Add(relayAddressBox);
        roomCreateButton = Button("＋ 创建在线房间", "#6d9e73", "#ffffff"); roomCreateButton.FontSize = 10; roomCreateButton.HorizontalAlignment = HorizontalAlignment.Stretch; roomCreateButton.Margin = new Thickness(0, 0, 0, 7); roomCreateButton.Click += async (s, e) => await CreateRoom(); roomPanel.Children.Add(roomCreateButton);
        roomPanel.Children.Add(new TextBlock { Text = "好友房间号", FontSize = 8, Foreground = Brush("#8d9a8f"), Margin = new Thickness(0, 0, 0, 3) });
        var joinRow = new Grid(); joinRow.ColumnDefinitions.Add(new ColumnDefinition()); joinRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        roomCodeBox.Height = 29; roomCodeBox.MaxLength = 12; roomCodeBox.Padding = new Thickness(7, 5, 7, 5); roomCodeBox.FontSize = 9; roomCodeBox.Foreground = Brush("#53675a"); roomCodeBox.Background = Brush("#fcfcf8"); roomCodeBox.BorderBrush = Brush("#e5e9df"); roomCodeBox.BorderThickness = new Thickness(1); roomCodeBox.Margin = new Thickness(0, 0, 6, 0); roomCodeBox.VerticalContentAlignment = VerticalAlignment.Center;
        joinRow.Children.Add(roomCodeBox); roomJoinButton = Button("加入 →", "#f0f4e9", "#66816b"); roomJoinButton.Click += async (s, e) => await JoinRoom(); Grid.SetColumn(roomJoinButton, 1); joinRow.Children.Add(roomJoinButton); roomPanel.Children.Add(joinRow);
        roomLeaveButton = Button("离开当前房间", "#fae9e4", "#b46e62"); roomLeaveButton.HorizontalAlignment = HorizontalAlignment.Stretch; roomLeaveButton.Margin = new Thickness(0, 7, 0, 0); roomLeaveButton.Visibility = Visibility.Collapsed; roomLeaveButton.Click += (s, e) => DisconnectRoom(true); roomPanel.Children.Add(roomLeaveButton);
        roomStatus.Text = "默认连接本机 ws://127.0.0.1:8787/ws；远程好友需填写可访问的公网服务器地址。"; roomStatus.FontSize = 8; roomStatus.Foreground = Brush("#829486"); roomStatus.TextWrapping = TextWrapping.Wrap; roomStatus.Margin = new Thickness(0, 8, 0, 0); roomPanel.Children.Add(roomStatus);
        side.Children.Add(Card(roomPanel, 13));

        var rosterCard = new StackPanel();
        var rosterHeader = new Grid(); rosterHeader.ColumnDefinitions.Add(new ColumnDefinition()); rosterHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        rosterHeader.Children.Add(new TextBlock { Text = "场上猫猫", FontSize = 12, FontWeight = FontWeights.Bold, Foreground = Brush("#41584a") });
        rosterCount.Text = "3 / 8"; rosterCount.FontSize = 9; rosterCount.Foreground = Brush("#91a094"); Grid.SetColumn(rosterCount, 1); rosterHeader.Children.Add(rosterCount);
        rosterCard.Children.Add(rosterHeader); roster.Margin = new Thickness(0, 12, 0, 0); rosterCard.Children.Add(roster);
        side.Children.Add(Card(rosterCard, 16));

        var controls = new StackPanel();
        controls.Children.Add(new TextBlock { Text = "战斗说明", FontSize = 12, FontWeight = FontWeights.Bold, Foreground = Brush("#41584a"), Margin = new Thickness(0, 0, 0, 10) });
        controls.Children.Add(ControlRow("W A S D", "走位移动"));
        controls.Children.Add(ControlRow("MOUSE", "指向瞄准 · 左键挥爪"));
        controls.Children.Add(ControlRow("SPACE", "挥爪攻击"));
        controls.Children.Add(ControlRow("Q", "双爪飞扑 · 高伤害"));
        controls.Children.Add(ControlRow("SHIFT", "朝瞄准方向闪避"));
        controls.Children.Add(ControlRow("CENTER", "站在中央据点，每秒 +5 分"));
        side.Children.Add(Card(controls, 15));

        message.Text = "挥爪命中可以击退对手；猫猫会很快回到场上。";
        message.FontSize = 9; message.Foreground = Brush("#a3ada3"); message.TextWrapping = TextWrapping.Wrap; message.Margin = new Thickness(4, 0, 4, 0); side.Children.Add(message);
    }

    static Border Card(UIElement child, double padding)
    {
        return new Border { Background = Brush("#fffef9"), BorderBrush = Brush("#e7ebe2"), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(14), Padding = new Thickness(padding), Margin = new Thickness(0, 0, 0, 11), Child = child };
    }
    static Button Button(string text, string bg, string fg)
    {
        var b = new Button { Content = text, Padding = new Thickness(10, 5, 10, 5), BorderThickness = new Thickness(0), Background = Brush(bg), Foreground = Brush(fg), FontSize = 9, FontWeight = FontWeights.SemiBold, Cursor = Cursors.Hand };
        b.Template = (ControlTemplate)System.Windows.Markup.XamlReader.Parse("<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml' TargetType='Button'><Border x:Name='b' Background='{TemplateBinding Background}' CornerRadius='8' Padding='{TemplateBinding Padding}'><ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/></Border><ControlTemplate.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Opacity' Value='.78'/></Trigger><Trigger Property='IsPressed' Value='True'><Setter TargetName='b' Property='Opacity' Value='.55'/></Trigger></ControlTemplate.Triggers></ControlTemplate>");
        return b;
    }
    static UIElement ControlRow(string key, string text)
    {
        var row = new Grid { Height = 30 }; row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(58) }); row.ColumnDefinitions.Add(new ColumnDefinition());
        var kb = new Border { BorderBrush = Brush("#e5e9e0"), BorderThickness = new Thickness(1), Background = Brush("#fafbf5"), CornerRadius = new CornerRadius(4), Padding = new Thickness(4, 2, 4, 2), Child = new TextBlock { Text = key, FontSize = 7, FontWeight = FontWeights.Bold, Foreground = Brush("#718276"), HorizontalAlignment = HorizontalAlignment.Center } };
        row.Children.Add(kb); var label = new TextBlock { Text = text, FontSize = 9, Foreground = Brush("#829086"), VerticalAlignment = VerticalAlignment.Center }; Grid.SetColumn(label, 1); row.Children.Add(label); return row;
    }

    async Task CreateRoom()
    {
        if (roomClient != null) DisconnectRoom(true);
        await ConnectRoom("create", "");
    }
    async Task JoinRoom()
    {
        string code = (roomCodeBox.Text ?? "").Trim().ToUpperInvariant();
        if (code.Length == 0) { roomStatus.Text = "先输入好友发来的房间号。"; roomCodeBox.Focus(); return; }
        if (roomClient != null) DisconnectRoom(true);
        await ConnectRoom("join", code);
    }
    async Task ConnectRoom(string action, string code)
    {
        string address = (relayAddressBox.Text ?? "").Trim();
        if (address.Length == 0) { roomStatus.Text = "请先填写 WebSocket 中继地址。"; return; }
        var client = new ArenaRoomClient(); roomClient = client;
        client.Message += packet => Dispatcher.BeginInvoke(new Action(() => HandleRoomMessage(client, packet)));
        client.Disconnected += () => Dispatcher.BeginInvoke(new Action(() => HandleRoomDisconnected(client)));
        roomCreateButton.IsEnabled = roomJoinButton.IsEnabled = false; connecting = true; connectTimer = 0;
        status.Text = "●  正在连接"; roomStatus.Text = "正在连接房间服务器…";
        try
        {
            await client.Connect(address);
            if (roomClient != client) return;
            var packet = new Dictionary<string, object> { ["type"] = action };
            if (action == "join") { packet["room"] = code; packet["name"] = cats["you"].Name; }
            await client.Send(packet);
        }
        catch (Exception ex)
        {
            connecting = false;
            if (roomClient == client) DisconnectRoom(false);
            SetConnectionStatus("●  本地练习", false);
            roomStatus.Text = "连接失败：" + ex.Message;
            roomCreateButton.IsEnabled = roomJoinButton.IsEnabled = true;
        }
    }
    void HandleRoomMessage(ArenaRoomClient source, Dictionary<string, object> packet)
    {
        if (source != roomClient || packet == null || !packet.TryGetValue("type", out var rawType)) return;
        string type = Convert.ToString(rawType) ?? "";
        if (type == "created")
        {
            connecting = false;
            ownNetId = ReadText(packet, "id", "host"); roomCode = ReadText(packet, "room", ""); roomHost = true; EnterOnlineRoom();
            roomCodeBox.Text = roomCode;
            roomStatus.Text = "房间号：" + roomCode + "。把号码和服务器地址发给好友。";
            status.Text = "●  房间已创建"; return;
        }
        if (type == "joined")
        {
            connecting = false;
            ownNetId = ReadText(packet, "id", ""); roomCode = ReadText(packet, "room", ""); roomHost = false;
            if (packet.TryGetValue("name", out var accepted) && !string.IsNullOrWhiteSpace(Convert.ToString(accepted))) cats["you"].Name = Convert.ToString(accepted);
            EnterOnlineRoom();
            roomStatus.Text = "已加入房间 " + roomCode + "，等房主同步场地…";
            status.Text = "●  已加入房间"; return;
        }
        if (type == "join" && roomHost)
        {
            string id = ReadText(packet, "id", ""), name = ReadText(packet, "name", "猫猫朋友");
            if (!string.IsNullOrEmpty(id) && !cats.ContainsKey(id))
            {
                var guest = AddCat(id, name, cats.Count + 1, false); guest.NetControlled = true;
                roomStatus.Text = name + " 加入房间了！房间号 " + roomCode;
                UpdateRoster(); SendHostState();
            }
            return;
        }
        if (type == "input" && roomHost)
        {
            string id = ReadText(packet, "id", "");
            if (cats.TryGetValue(id, out var player) && player.NetControlled)
            {
                player.Vx = Clamp(ReadNumber(packet, "dx", 0), -1, 1); player.Vy = Clamp(ReadNumber(packet, "dy", 0), -1, 1);
                player.Aim = ReadNumber(packet, "aim", player.Aim); player.MovePressed = Math.Abs(player.Vx) + Math.Abs(player.Vy) > .01;
                if (ReadBool(packet, "attack")) Attack(player, false);
                if (ReadBool(packet, "pounce")) Pounce(player);
                if (ReadBool(packet, "dash")) Dash(player);
            }
            return;
        }
        if (type == "rename" && roomHost)
        {
            string id = ReadText(packet, "id", "");
            if (cats.TryGetValue(id, out var renamed)) renamed.Name = ReadText(packet, "name", renamed.Name);
            UpdateRoster(); return;
        }
        if (type == "leave" && roomHost)
        {
            string id = ReadText(packet, "id", ""); RemoveCat(id); roomStatus.Text = "有猫友离开了房间。"; UpdateRoster(); SendHostState(); return;
        }
        if (type == "state" && !roomHost) { ApplyRoomState(packet); return; }
        if (type == "host-left")
        {
            roomStatus.Text = "房主离开了；已回到本地练习场。";
            DisconnectRoom(false); StartPracticeBots(); return;
        }
        if (type == "error")
        {
            string reason = ReadText(packet, "message", "room-error");
            roomStatus.Text = reason == "room-not-found" ? "没有找到这个房间号。" : reason == "room-full" ? "房间已满，最多 8 只猫猫。" : "房间连接错误：" + reason;
            if (!online) { DisconnectRoom(false); SetConnectionStatus("●  本地练习", false); }
            roomCreateButton.IsEnabled = roomJoinButton.IsEnabled = true;
        }
    }
    void HandleRoomDisconnected(ArenaRoomClient source)
    {
        if (source != roomClient) return;
        roomStatus.Text = online ? "房间连接中断；已回到本地练习场。" : "服务器连接中断，请检查地址后重试。";
        connecting = false;
        DisconnectRoom(false); StartPracticeBots();
    }
    void EnterOnlineRoom()
    {
        online = true; connecting = false; connectTimer = 0; roomCreateButton.IsEnabled = roomJoinButton.IsEnabled = true; roomLeaveButton.Visibility = Visibility.Visible;
        objectiveOwner = null; objectiveContested = false; objectiveTick = 0; objectiveVisualKey = null;
        RemovePracticeBots();
        var me = cats["you"]; me.Hp = 100; me.Score = me.KOs = 0; me.RespawnTime = me.HitTime = 0; me.X = Math.Max(120, field.ActualWidth * .35); me.Y = Math.Max(130, field.ActualHeight * .5); me.Anim.play(Act.idle, true);
        SetConnectionStatus(roomHost ? "●  在线房主" : "●  在线玩家", true);
        if (roomHost) { stateSendTimer = .2; SendHostState(); }
        UpdateRoster();
    }
    void SetConnectionStatus(string text, bool connected)
    {
        status.Text = text; status.Foreground = Brush(connected ? "#5e8a63" : "#5e8a63");
    }
    void RemovePracticeBots()
    {
        foreach (var id in cats.Values.Where(p => p.Bot).Select(p => p.Id).ToArray()) RemoveCat(id);
    }
    void StartPracticeBots()
    {
        if (closing) return;
        if (!cats.ContainsKey("bot-1")) AddCat("bot-1", "Mochi", 2, true);
        if (!cats.ContainsKey("bot-2")) AddCat("bot-2", "Midnight", 0, true);
        status.Text = "●  本地练习"; status.Foreground = Brush("#5e8a63"); roomLeaveButton.Visibility = Visibility.Collapsed;
        roomCreateButton.IsEnabled = roomJoinButton.IsEnabled = true;
        UpdateRoster();
    }
    void DisconnectRoom(bool sendLeave)
    {
        var client = roomClient; roomClient = null;
        online = roomHost = connecting = false; connectTimer = 0; ownNetId = null; roomCode = ""; pendingAttack = pendingPounce = pendingDash = false;
        if (client != null)
        {
            client.Message -= null; // event handlers close over client; disposing cancels the receive loop safely.
            if (sendLeave) SendLeaveAndDispose(client); else client.Dispose();
        }
        foreach (var id in cats.Values.Where(p => p.Id != "you" && !p.Bot).Select(p => p.Id).ToArray()) RemoveCat(id);
        roomLeaveButton.Visibility = Visibility.Collapsed;
        roomCreateButton.IsEnabled = roomJoinButton.IsEnabled = true;
        if (!closing) { SetConnectionStatus("●  本地练习", false); UpdateRoster(); if (sendLeave) StartPracticeBots(); }
    }
    async void SendLeaveAndDispose(ArenaRoomClient client)
    {
        try { await client.Send(new Dictionary<string, object> { ["type"] = "leave" }); }
        catch { }
        finally { client.Dispose(); }
    }
    void RemoveCat(string id)
    {
        if (string.IsNullOrEmpty(id) || id == "you" || !cats.TryGetValue(id, out var p)) return;
        cats.Remove(id); field.Children.Remove(p.Image); field.Children.Remove(p.NamePlate); field.Children.Remove(p.HpCanvas); p.Dispose();
    }
    static string ReadText(Dictionary<string, object> packet, string key, string fallback)
    {
        return packet.TryGetValue(key, out var value) && value != null ? Convert.ToString(value) : fallback;
    }
    static double ReadNumber(Dictionary<string, object> packet, string key, double fallback)
    {
        if (!packet.TryGetValue(key, out var value) || value == null) return fallback;
        try { double n = Convert.ToDouble(value); return double.IsNaN(n) || double.IsInfinity(n) ? fallback : n; } catch { return fallback; }
    }
    static bool ReadBool(Dictionary<string, object> packet, string key) => packet.TryGetValue(key, out var value) && value is bool b && b;
    static double Clamp(double x, double min, double max) => Math.Max(min, Math.Min(max, x));

    async void SafeSend(ArenaRoomClient client, IDictionary<string, object> packet)
    {
        if (client == null) return;
        try { await client.Send(packet); }
        catch (Exception ex) { if (roomClient == client) roomStatus.Text = "网络发送失败：" + ex.Message; }
    }

    void ApplyRoomState(Dictionary<string, object> packet)
    {
        objectiveOwner = ReadText(packet, "objective", "");
        objectiveContested = ReadBool(packet, "objectiveContested");
        UpdateObjectiveVisual();
        if (!packet.TryGetValue("players", out var raw) || !(raw is System.Collections.IEnumerable list)) return;
        var seen = new HashSet<string>();
        foreach (var item in list)
        {
            var data = item as Dictionary<string, object>; if (data == null) continue;
            string id = ReadText(data, "id", ""); if (id.Length == 0) continue;
            seen.Add(id);
            bool local = id == ownNetId;
            Fighter p;
            if (local) p = cats["you"];
            else if (!cats.TryGetValue(id, out p)) p = AddCat(id, ReadText(data, "name", "猫猫朋友"), (int)ReadNumber(data, "style", cats.Count + 1), false);
            if (!local) { p.NetControlled = true; p.Name = ReadText(data, "name", p.Name); }
            p.TargetX = ReadNumber(data, "x", p.X); p.TargetY = ReadNumber(data, "y", p.Y); p.HasTarget = true;
            p.Aim = ReadNumber(data, "aim", p.Aim); p.Hp = Clamp(ReadNumber(data, "hp", p.Hp), 0, 100);
            p.Score = (int)ReadNumber(data, "score", p.Score); p.KOs = (int)ReadNumber(data, "kos", p.KOs);
            p.RespawnTime = ReadNumber(data, "respawn", p.RespawnTime); p.HitTime = ReadNumber(data, "hit", p.HitTime); p.DashTime = ReadNumber(data, "dash", p.DashTime);
            p.Anim.heading = (float)ReadNumber(data, "heading", p.Aim); p.Anim.gait = (float)ReadNumber(data, "gait", p.Anim.gait);
            p.Anim.phase = (float)ReadNumber(data, "phase", p.Anim.phase);
            int action = (int)ReadNumber(data, "act", (int)p.Anim.act);
            if (action >= 0 && action <= (int)Act.play && p.Anim.act != (Act)action) p.Anim.play((Act)action, true);
            p.Anim.t = (float)ReadNumber(data, "actT", p.Anim.t);
        }
        foreach (var remote in cats.Values.Where(p => p.Id != "you" && !p.Bot && !seen.Contains(p.Id)).Select(p => p.Id).ToArray()) RemoveCat(remote);
        roomStatus.Text = "已连接房间 " + roomCode + " · 猫友 " + Math.Max(0, cats.Count - 1) + " 位";
        UpdateRoster();
    }

    string ObjectiveId(Fighter p) => p.Id == "you" && !string.IsNullOrEmpty(ownNetId) ? ownNetId : p.Id;
    Fighter ObjectiveFighter()
    {
        if (string.IsNullOrEmpty(objectiveOwner)) return null;
        return cats.Values.FirstOrDefault(p => ObjectiveId(p) == objectiveOwner || p.Id == objectiveOwner);
    }
    void UpdateObjectiveVisual()
    {
        if (objectiveRing == null || objectiveRing.Width <= 0) return;
        var owner = ObjectiveFighter();
        string visualKey = objectiveContested ? "contested" : owner == null ? "none" : ObjectiveId(owner);
        if (visualKey == objectiveVisualKey) return;
        objectiveVisualKey = visualKey;
        if (objectiveContested)
        {
            objectiveRing.Stroke = Brush("#d88f79"); objectiveLabel.Foreground = Brush("#b76d5e"); objectiveLabel.Text = "CONTESTED";
        }
        else if (owner != null)
        {
            bool mine = owner.Id == "you" || owner.Id == ownNetId;
            objectiveRing.Stroke = Brush(mine ? "#6eaa79" : "#d6a05c"); objectiveLabel.Foreground = Brush(mine ? "#5f8d67" : "#aa7b47");
            objectiveLabel.Text = (mine ? "YOU +5" : owner.Name + " +5");
        }
        else
        {
            objectiveRing.Stroke = Brush("#e2bd72"); objectiveLabel.Foreground = Brush("#96794a"); objectiveLabel.Text = "PAW POINT";
        }
    }
    void SimulateObjective(double dt)
    {
        double cx = field.ActualWidth / 2, cy = field.ActualHeight / 2;
        double radius = Math.Max(45, Math.Min(field.ActualWidth, field.ActualHeight) * .115);
        var inside = cats.Values.Where(p => p.RespawnTime <= 0 && (p.X - cx) * (p.X - cx) + (p.Y - cy) * (p.Y - cy) <= radius * radius).ToArray();
        objectiveContested = inside.Length > 1;
        if (inside.Length == 1)
        {
            var p = inside[0]; objectiveOwner = ObjectiveId(p); objectiveTick += dt;
            if (objectiveTick >= 1)
            {
                objectiveTick -= 1; p.Score += 5; objectiveMessageTimer = 1.4;
                message.Text = (p.Id == "you" ? "You captured the Paw Point! +5" : p.Name + " captured the Paw Point");
            }
        }
        else { objectiveOwner = null; objectiveTick = 0; }
        objectiveMessageTimer = Math.Max(0, objectiveMessageTimer - dt);
        UpdateObjectiveVisual();
    }

    void DrawArenaDecor()
    {
        if (field.ActualWidth < 50 || field.ActualHeight < 50) return;
        // Static arena dressing is rebuilt only on resize, underneath the real rendered cats.
        var oldCats = cats.Values.SelectMany(c => new UIElement[] { c.Image, c.NamePlate, c.HpCanvas }).ToArray();
        foreach (var child in oldCats) field.Children.Remove(child);
        field.Children.Clear();
        double w = field.ActualWidth, h = field.ActualHeight;
        var ring = new Ellipse { Width = w * .74, Height = h * .68, Stroke = Brush("#b9dac4"), StrokeThickness = 2, StrokeDashArray = new DoubleCollection { 2, 5 }, Fill = Brush("#d2e9d6"), IsHitTestVisible = false };
        Canvas.SetLeft(ring, (w - ring.Width) / 2); Canvas.SetTop(ring, (h - ring.Height) / 2); field.Children.Add(ring);
        var center = new Ellipse { Width = Math.Min(w, h) * .22, Height = Math.Min(w, h) * .16, Fill = Brush("#eef3df"), Stroke = Brush("#e4ecd8"), StrokeThickness = 4, IsHitTestVisible = false };
        Canvas.SetLeft(center, (w - center.Width) / 2); Canvas.SetTop(center, (h - center.Height) / 2); field.Children.Add(center);
        objectiveRing.Width = Math.Min(w, h) * .24; objectiveRing.Height = Math.Min(w, h) * .18;
        Canvas.SetLeft(objectiveRing, (w - objectiveRing.Width) / 2); Canvas.SetTop(objectiveRing, (h - objectiveRing.Height) / 2); field.Children.Add(objectiveRing);
        objectiveLabel.Text = "PAW POINT"; objectiveLabel.Width = objectiveRing.Width; objectiveLabel.Height = 18;
        Canvas.SetLeft(objectiveLabel, (w - objectiveLabel.Width) / 2); Canvas.SetTop(objectiveLabel, (h - objectiveRing.Height) / 2 - 9); field.Children.Add(objectiveLabel);
        AddBush(w * .1, h * .18); AddBush(w * .9, h * .18); AddBush(w * .1, h * .82); AddBush(w * .9, h * .82);
        var hint = new Border { Padding = new Thickness(12, 7, 12, 7), CornerRadius = new CornerRadius(10), Background = new SolidColorBrush(Color.FromArgb(235, 255, 254, 248)), Child = new TextBlock { Text = "✦  欢迎来到猫猫游乐园  ✦", FontSize = 9, FontWeight = FontWeights.SemiBold, Foreground = Brush("#829486") }, IsHitTestVisible = false };
        Canvas.SetLeft(hint, (w - 166) / 2); Canvas.SetTop(hint, 10); field.Children.Add(hint);
        rendererLoading.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
        Canvas.SetLeft(rendererLoading, (w - rendererLoading.DesiredSize.Width) / 2); Canvas.SetTop(rendererLoading, h * .5 - rendererLoading.DesiredSize.Height / 2); field.Children.Add(rendererLoading);
        foreach (var c in cats.Values) { field.Children.Add(c.Image); field.Children.Add(c.NamePlate); field.Children.Add(c.HpCanvas); }
        UpdateObjectiveVisual();
    }
    void AddBush(double x, double y)
    {
        var b = new Ellipse { Width = 43, Height = 23, Fill = Brush("#a9cca3"), IsHitTestVisible = false };
        Canvas.SetLeft(b, x - 22); Canvas.SetTop(b, y - 12); field.Children.Add(b);
        var dot = new Ellipse { Width = 6, Height = 6, Fill = Brush("#e8a193"), IsHitTestVisible = false };
        Canvas.SetLeft(dot, x + 3); Canvas.SetTop(dot, y - 17); field.Children.Add(dot);
    }

    Fighter AddCat(string id, string name, int style, bool bot)
    {
        double w = Math.Max(700, field.ActualWidth), h = Math.Max(480, field.ActualHeight);
        var p = new Fighter(id, name, style, w * (.28 + cats.Count * .23), h * (.40 + cats.Count * .17), bot);
        cats[id] = p;
        field.Children.Add(p.Image); field.Children.Add(p.NamePlate); field.Children.Add(p.HpCanvas);
        RenderCat(p);
        UpdateRoster();
        return p;
    }
    void CenterInitial()
    {
        if (field.ActualWidth < 100 || field.ActualHeight < 100) return;
        if (gameTime > .3) return;
        var ordered = cats.Values.ToArray();
        double[] x = { .32, .62, .52 }, y = { .50, .43, .66 };
        for (int i = 0; i < ordered.Length; i++)
        {
            double px = i < x.Length ? x[i] : .5 + .29 * Math.Cos(-Math.PI / 2 + Math.PI * 2 * i / ordered.Length);
            double py = i < y.Length ? y[i] : .5 + .29 * Math.Sin(-Math.PI / 2 + Math.PI * 2 * i / ordered.Length);
            ordered[i].X = field.ActualWidth * px; ordered[i].Y = field.ActualHeight * py;
        }
    }

    void OnArenaKeyDown(object sender, KeyEventArgs e)
    {
        if (Keyboard.FocusedElement is TextBox) return;
        if (e.Key == Key.Space) { if (!down.Contains(e.Key)) LocalAttack(false); down.Add(e.Key); e.Handled = true; return; }
        if (e.Key == Key.Q) { if (!down.Contains(e.Key)) LocalPounce(); down.Add(e.Key); e.Handled = true; return; }
        if (e.Key == Key.LeftShift || e.Key == Key.RightShift) { if (!down.Contains(e.Key)) LocalDash(); down.Add(e.Key); e.Handled = true; return; }
        down.Add(e.Key);
        if (e.Key == Key.Up || e.Key == Key.Down || e.Key == Key.Left || e.Key == Key.Right || e.Key == Key.W || e.Key == Key.A || e.Key == Key.S || e.Key == Key.D) e.Handled = true;
    }
    void OnArenaKeyUp(object sender, KeyEventArgs e) => down.Remove(e.Key);
    void UpdateAim()
    {
        if (!cats.TryGetValue("you", out var p)) return;
        p.Aim = Math.Atan2(mouse.Y - p.Y, mouse.X - p.X);
    }

    void Tick(object sender, EventArgs e)
    {
        if (closing) return;
        double now = watch.Seconds, dt = Math.Max(.001, Math.Min(.04, now - lastUi)); lastUi = now; gameTime += dt;
        uiTimer += dt;
        if (connecting)
        {
            connectTimer += dt;
            if (connectTimer > 12) { roomStatus.Text = "连接超时，请检查服务器是否运行，并确认远程地址可访问。"; DisconnectRoom(false); StartPracticeBots(); }
        }
        var you = cats["you"];
        UpdateAim();
        double ix = (down.Contains(Key.D) || down.Contains(Key.Right) ? 1 : 0) - (down.Contains(Key.A) || down.Contains(Key.Left) ? 1 : 0);
        double iy = (down.Contains(Key.S) || down.Contains(Key.Down) ? 1 : 0) - (down.Contains(Key.W) || down.Contains(Key.Up) ? 1 : 0);
        if (ix != 0 || iy != 0) { double len = Math.Sqrt(ix * ix + iy * iy); you.Vx = ix / len; you.Vy = iy / len; you.MovePressed = true; }
        else { you.Vx = you.Vy = 0; you.MovePressed = false; }
        Simulate(you, dt, false);
        if (!online)
        {
            foreach (var bot in cats.Values.Where(x => x.Bot)) Think(bot, dt);
            foreach (var p in cats.Values.Where(x => x.Bot)) Simulate(p, dt, true);
        }
        else if (roomHost)
        {
            foreach (var p in cats.Values.Where(x => x.NetControlled).ToArray()) Simulate(p, dt, true);
            stateSendTimer += dt;
            if (stateSendTimer >= .05) { stateSendTimer = 0; SendHostState(); }
        }
        else
        {
            inputSendTimer += dt;
            if (inputSendTimer >= .045) { inputSendTimer = 0; SendGuestInput(); }
            AdvanceGuestState(dt);
        }
        if (!online || roomHost) SimulateObjective(dt);
        else UpdateObjectiveVisual();
        renderTimer += dt;
        if (renderTimer >= 1.0 / 30.0)
        {
            renderTimer -= 1.0 / 30.0;
            foreach (var p in cats.Values) RenderCat(p);
        }
        if (uiTimer > .17)
        {
            uiTimer = 0; UpdateRoster(); score.Text = "得分  " + you.Score; clock.Text = TimeText(gameTime);
            abilities.Text = "爪击 " + CooldownText(you.AttackCd) + "  ·  飞扑 " + CooldownText(you.PounceCd) + "  ·  闪避 " + CooldownText(you.DashCd);
            abilities.Foreground = Brush(you.HitTime > 0 ? "#d38b78" : "#87998a");
        }
    }
    static string CooldownText(double seconds) => seconds <= .01 ? "READY" : seconds.ToString("0.0") + "s";
    static string TimeText(double seconds) => string.Format("{0:00}:{1:00}", (int)seconds / 60, (int)seconds % 60);

    void Think(Fighter p, double dt)
    {
        p.BotThink -= dt;
        if (p.BotThink > 0 || p.RespawnTime > 0 || p.HitTime > 0) return;
        p.BotThink = .12 + random.NextDouble() * .12;
        var target = cats["you"];
        if (target.RespawnTime > 0) return;
        double dx = target.X - p.X, dy = target.Y - p.Y, dist = Math.Sqrt(dx * dx + dy * dy);
        p.Aim = Math.Atan2(dy, dx);
        double orbit = Math.Sin(gameTime * 1.4 + (p.Id == "bot-1" ? 0 : 1.8)) * .22;
        if (dist > 58) { p.Vx = dx / Math.Max(1, dist) - dy / Math.Max(1, dist) * orbit; p.Vy = dy / Math.Max(1, dist) + dx / Math.Max(1, dist) * orbit; }
        else { p.Vx = -dy / Math.Max(1, dist) * orbit; p.Vy = dx / Math.Max(1, dist) * orbit; }
        p.MovePressed = dist > 13;
        if (dist < 91 && p.AttackCd <= 0 && random.NextDouble() < .72) Attack(p, false);
        else if (dist > 185 && p.PounceCd <= 0 && random.NextDouble() < .06) Pounce(p);
    }

    void LocalAttack(bool strong)
    {
        var p = cats["you"];
        if (!online || roomHost) { Attack(p, strong); return; }
        if (p.RespawnTime > 0 || p.HitTime > 0 || p.AttackCd > 0) return;
        p.AttackCd = .38; p.AttackTime = .42; p.StrongAttack = false; p.Anim.held = false; p.Anim.play(Act.leftPaw, true); pendingAttack = true;
    }
    void LocalPounce()
    {
        var p = cats["you"];
        if (!online || roomHost) { Pounce(p); return; }
        if (p.RespawnTime > 0 || p.HitTime > 0 || p.PounceCd > 0) return;
        p.PounceCd = 4.5; p.DashTime = .2; p.AttackTime = .5; p.StrongAttack = true; p.Anim.heading = (float)p.Aim; p.Anim.gait = 3.2f; p.Anim.play(Act.bothPaws, true); pendingPounce = true;
    }
    void LocalDash()
    {
        var p = cats["you"];
        if (!online || roomHost) { Dash(p); return; }
        if (p.RespawnTime > 0 || p.HitTime > 0 || p.DashCd > 0) return;
        p.DashCd = 1.35; p.DashTime = .18; p.Anim.heading = (float)p.Aim; p.Anim.gait = 3.4f; p.Anim.play(Act.run, true); pendingDash = true;
    }
    void SendGuestInput()
    {
        if (roomClient == null) return;
        var p = cats["you"];
        SafeSend(roomClient, new Dictionary<string, object> {
            ["type"] = "input", ["dx"] = p.Vx, ["dy"] = p.Vy, ["aim"] = p.Aim,
            ["attack"] = pendingAttack, ["pounce"] = pendingPounce, ["dash"] = pendingDash
        });
        pendingAttack = pendingPounce = pendingDash = false;
    }
    void AdvanceGuestState(double dt)
    {
        foreach (var p in cats.Values.Where(x => x.Id != "you" && !x.Bot))
        {
            if (p.HasTarget) { double f = 1 - Math.Exp(-dt * 14); p.X += (p.TargetX - p.X) * f; p.Y += (p.TargetY - p.Y) * f; }
            p.Anim.step((float)dt);
        }
        var me = cats["you"];
        if (me.HasTarget) { double f = 1 - Math.Exp(-dt * (me.MovePressed ? 2.4 : 7)); me.X += (me.TargetX - me.X) * f; me.Y += (me.TargetY - me.Y) * f; }
    }
    void SendHostState()
    {
        if (roomClient == null || !roomHost) return;
        var data = new List<object>();
        foreach (var p in cats.Values)
        {
            data.Add(new Dictionary<string, object> {
                ["id"] = p.Id == "you" ? ownNetId : p.Id, ["name"] = p.Name, ["style"] = p.StyleIndex,
                ["x"] = p.X, ["y"] = p.Y, ["aim"] = p.Aim, ["hp"] = p.Hp, ["score"] = p.Score, ["kos"] = p.KOs,
                ["respawn"] = p.RespawnTime, ["hit"] = p.HitTime, ["dash"] = p.DashTime,
                ["heading"] = p.Anim.heading, ["gait"] = p.Anim.gait, ["phase"] = p.Anim.phase,
                ["act"] = (int)p.Anim.act, ["actT"] = p.Anim.t
            });
        }
        SafeSend(roomClient, new Dictionary<string, object> { ["type"] = "state", ["objective"] = objectiveOwner ?? "", ["objectiveContested"] = objectiveContested, ["players"] = data });
    }

    void Simulate(Fighter p, double dt, bool ai)
    {
        p.AttackCd = Math.Max(0, p.AttackCd - dt); p.DashCd = Math.Max(0, p.DashCd - dt); p.PounceCd = Math.Max(0, p.PounceCd - dt); p.Flash = Math.Max(0, p.Flash - dt);
        p.AttackTime = Math.Max(0, p.AttackTime - dt);
        if (p.HitTime > 0)
        {
            p.HitTime = Math.Max(0, p.HitTime - dt);
            if (p.RespawnTime > 0) p.RespawnTime = Math.Max(0, p.RespawnTime - dt);
            p.Anim.step((float)dt);
            if (p.HitTime <= 0 && p.RespawnTime <= 0)
            {
                if (p.Hp <= 0) { p.Hp = 100; p.X = 100 + random.NextDouble() * Math.Max(150, field.ActualWidth - 200); p.Y = 105 + random.NextDouble() * Math.Max(120, field.ActualHeight - 210); p.Anim.play(Act.wake, true); }
                else p.Anim.play(Act.idle);
            }
            return;
        }
        if (p.RespawnTime > 0)
        {
            p.RespawnTime -= dt;
            p.Anim.step((float)dt);
            if (p.RespawnTime <= 0) { p.Hp = 100; p.X = 100 + random.NextDouble() * Math.Max(150, field.ActualWidth - 200); p.Y = 105 + random.NextDouble() * Math.Max(120, field.ActualHeight - 210); p.Anim.play(Act.wake, true); }
            return;
        }
        if (p.DashTime > 0)
        {
            p.DashTime -= dt; p.X += Math.Cos(p.Aim) * 400 * dt; p.Y += Math.Sin(p.Aim) * 400 * dt;
        }
        else if (Math.Abs(p.Vx) + Math.Abs(p.Vy) > .01)
        {
            double len = Math.Sqrt(p.Vx * p.Vx + p.Vy * p.Vy); p.X += p.Vx / len * 153 * dt; p.Y += p.Vy / len * 153 * dt;
        }
        p.X = Math.Max(35, Math.Min(Math.Max(36, field.ActualWidth - 35), p.X)); p.Y = Math.Max(65, Math.Min(Math.Max(66, field.ActualHeight - 26), p.Y));
        if (!ai) p.Anim.heading = (float)p.Aim;
        else if (Math.Abs(p.Vx) + Math.Abs(p.Vy) > .01) p.Anim.heading = (float)Math.Atan2(p.Vy, p.Vx);
        p.Anim.gait = p.DashTime > 0 ? 3.2f : (float)(Math.Abs(p.Vx) + Math.Abs(p.Vy) > .01 ? 1.8 : 1.3);
        if (p.AttackTime > 0) p.Anim.play(p.StrongAttack ? Act.bothPaws : Act.leftPaw);
        else if (p.DashTime > 0 || Math.Abs(p.Vx) + Math.Abs(p.Vy) > .01) p.Anim.play(Act.run);
        else if (p.Anim.act == Act.run) p.Anim.play(Act.idle);
        p.Anim.step((float)dt);
    }

    void Attack(Fighter attacker, bool strong)
    {
        if (attacker.RespawnTime > 0 || attacker.HitTime > 0 || attacker.AttackCd > 0) return;
        attacker.AttackCd = strong ? .72 : .38; attacker.Anim.held = false;
        attacker.AttackTime = strong ? .5 : .42; attacker.StrongAttack = strong;
        attacker.Anim.play(strong ? Act.bothPaws : Act.leftPaw, true);
        double range = strong ? 118 : 83, cone = strong ? .9 : .74;
        foreach (var target in cats.Values.Where(x => x != attacker && x.RespawnTime <= 0))
        {
            double dx = target.X - attacker.X, dy = target.Y - attacker.Y, dist = Math.Sqrt(dx * dx + dy * dy);
            double angle = Math.Atan2(dy, dx); double delta = Math.Abs(M.wrapAngle((float)(angle - attacker.Aim)));
            if (dist <= range && delta <= cone) Hit(attacker, target, strong ? 34 : 23, dx, dy);
        }
    }
    void Pounce(Fighter p)
    {
        if (p.RespawnTime > 0 || p.PounceCd > 0) return;
        p.PounceCd = 4.5; p.DashTime = .2; p.AttackTime = .5; p.StrongAttack = true; p.Anim.heading = (float)p.Aim; p.Anim.gait = 3.2f; p.Anim.play(Act.bothPaws, true);
        // A hit checks at the landing point; the camera-friendly squash/run motion remains the original Animator.
        double tx = p.X + Math.Cos(p.Aim) * 84, ty = p.Y + Math.Sin(p.Aim) * 84;
        foreach (var target in cats.Values.Where(x => x != p && x.RespawnTime <= 0))
        {
            double dx = target.X - tx, dy = target.Y - ty;
            if (dx * dx + dy * dy < 76 * 76) Hit(p, target, 38, dx, dy);
        }
    }
    void Dash(Fighter p)
    {
        if (p.RespawnTime > 0 || p.DashCd > 0) return;
        p.DashCd = 1.35; p.DashTime = .18; p.Anim.heading = (float)p.Aim; p.Anim.gait = 3.4f; p.Anim.play(Act.run, true);
    }
    void Hit(Fighter attacker, Fighter target, int amount, double dx, double dy)
    {
        target.Hp = Math.Max(0, target.Hp - amount); target.Flash = .18;
        double len = Math.Sqrt(dx * dx + dy * dy); if (len < 1) len = 1;
        target.X = Math.Max(35, Math.Min(field.ActualWidth - 35, target.X + dx / len * 27));
        target.Y = Math.Max(65, Math.Min(field.ActualHeight - 26, target.Y + dy / len * 27));
        attacker.Score += 10;
        if (target.Hp <= 0)
        {
            attacker.KOs++; attacker.Score += 100; target.RespawnTime = 1.35; target.HitTime = 1.35; target.Anim.play(Act.fall, true);
            message.Text = attacker == cats["you"] ? target.Name + " 被拍飞啦！ ✦" : "小心！" + target.Name + " 被拍飞啦";
        }
        else { target.HitTime = 1.05; target.Anim.play(Act.fall, true); }
    }

    void RenderCat(Fighter p)
    {
        if (field.ActualWidth < 20 || field.ActualHeight < 20) return;
        // Shader compilation can be slow on first launch; warm the shared renderer off the UI thread.
        if (!rendererWarmup.IsCompleted) return;
        rendererWarmup.GetAwaiter().GetResult();
        rendererLoading.Visibility = Visibility.Collapsed;
        Still.Live(p.Surface, p.Anim, p.Skin, 1);
        Marshal.Copy(p.Surface.bits, p.Pixels, 0, p.Pixels.Length);
        p.Bitmap.WritePixels(new Int32Rect(0, 0, (int)CatW, (int)CatH), p.Pixels, (int)CatW * 4, 0);
        Canvas.SetLeft(p.Image, p.X - BaseX); Canvas.SetTop(p.Image, p.Y - BaseY);
        string label = p.Name + (p.Id == "you" ? "  ·  YOU" : "");
        if (p.RenderedLabel != label)
        {
            p.RenderedLabel = label; p.Label.Text = label; p.NameMeasured = false;
        }
        if (!p.NameMeasured)
        {
            p.NamePlate.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            p.NameMeasured = true;
        }
        Canvas.SetLeft(p.NamePlate, p.X - p.NamePlate.DesiredSize.Width / 2); Canvas.SetTop(p.NamePlate, p.Y - 194);
        double hp = Math.Max(0, p.Hp);
        if (Math.Abs(p.RenderedHp - hp) > .1) { p.RenderedHp = hp; p.Bar.Width = 42 * hp / 100; }
        bool lowHp = p.Hp < 35;
        if (p.LowHpVisual != lowHp) { p.LowHpVisual = lowHp; p.Bar.Background = lowHp ? HpRedBrush : HpGreenBrush; }
        Canvas.SetLeft(p.HpCanvas, p.X - 21); Canvas.SetTop(p.HpCanvas, p.Y - 169);
        Panel.SetZIndex(p.Image, (int)p.Y); Panel.SetZIndex(p.NamePlate, 4000 + (int)p.Y); Panel.SetZIndex(p.HpCanvas, 4000 + (int)p.Y + 1);
    }

    void UpdateRoster()
    {
        if (!Dispatcher.CheckAccess()) { Dispatcher.BeginInvoke(new Action(UpdateRoster)); return; }
        rosterCount.Text = cats.Count + " / 8";
        roster.Children.Clear();
        foreach (var p in cats.Values.OrderBy(x => x.Id == "you" ? 0 : 1))
        {
            var row = new Grid { Margin = new Thickness(0, 0, 0, 6), Height = 39 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(30) }); row.ColumnDefinitions.Add(new ColumnDefinition()); row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(50) });
            var avatar = new Border { Width = 25, Height = 25, CornerRadius = new CornerRadius(8), Background = Brush(p.Skin.id == "marmalade" ? "#ffe0bf" : p.Skin.id == "tuxedo" ? "#e8e0f4" : "#d8e9ee"), Child = new TextBlock { Text = "🐾", FontSize = 13, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center } };
            row.Children.Add(avatar);
            var name = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            name.Children.Add(new TextBlock { Text = p.Name, FontSize = 9, FontWeight = FontWeights.SemiBold, Foreground = Brush("#53675a") });
            name.Children.Add(new TextBlock { Text = (p.Id == "you" ? "你" : "练习伙伴") + " · " + p.KOs + " 次击倒", FontSize = 7, Foreground = Brush("#a0aaa0") });
            Grid.SetColumn(name, 1); row.Children.Add(name);
            var hpText = new TextBlock { Text = (int)p.Hp + " HP", FontSize = 7, Foreground = Brush("#98a398"), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Center };
            Grid.SetColumn(hpText, 2); row.Children.Add(hpText); roster.Children.Add(row);
        }
    }
    void Reset()
    {
        if (online && !roomHost) { roomStatus.Text = "只有房主可以重置当前对局。"; return; }
        gameTime = 0;
        objectiveOwner = null; objectiveContested = false; objectiveTick = 0; objectiveVisualKey = null;
        var ps = cats.Values.ToArray();
        double[] x = { .32, .62, .52 }, y = { .50, .43, .66 };
        for (int i = 0; i < ps.Length; i++)
        {
            var p = ps[i]; p.Hp = 100; p.Score = p.KOs = 0; p.RespawnTime = p.AttackCd = p.DashCd = p.PounceCd = 0; p.Anim.play(Act.idle, true);
            double px = i < x.Length ? x[i] : .5 + .29 * Math.Cos(-Math.PI / 2 + Math.PI * 2 * i / ps.Length);
            double py = i < y.Length ? y[i] : .5 + .29 * Math.Sin(-Math.PI / 2 + Math.PI * 2 * i / ps.Length);
            p.X = Math.Max(100, field.ActualWidth * px); p.Y = Math.Max(150, field.ActualHeight * py);
        }
        message.Text = "新的比赛开始啦！"; UpdateRoster(); if (roomHost) SendHostState();
    }
}
