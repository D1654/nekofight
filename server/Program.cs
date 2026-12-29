using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.FileProviders;

var app = WebApplication.Create(args);
var rooms = new ConcurrentDictionary<string, Room>(StringComparer.OrdinalIgnoreCase);
var gate = new object();

app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });
var bundledWeb = Path.Combine(AppContext.BaseDirectory, "wwwroot");
var sourceWeb = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "web"));
var webRoot = Directory.Exists(bundledWeb) ? bundledWeb : sourceWeb;
app.UseFileServer(new FileServerOptions { FileProvider = new PhysicalFileProvider(webRoot), EnableDefaultFiles = true });
app.MapGet("/health", () => Results.Json(new { ok = true, service = "cat-cursor-rooms" }));
app.Map("/ws", async context =>
{
    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        await context.Response.WriteAsync("WebSocket required");
        return;
    }

    using var socket = await context.WebSockets.AcceptWebSocketAsync();
    var client = new Player(socket);
    try
    {
        while (socket.State == WebSocketState.Open)
        {
            var raw = await ReadText(socket, context.RequestAborted);
            if (raw is null) break;
            JsonObject? msg;
            try { msg = JsonNode.Parse(raw) as JsonObject; }
            catch { await client.Send(new { type = "error", message = "invalid-json" }); continue; }
            if (msg is null) { await client.Send(new { type = "error", message = "invalid-message" }); continue; }
            var type = (string?)msg["type"];

            if (type == "create")
            {
                if (client.Room is not null) { await client.Send(new { type = "error", message = "already-in-room" }); continue; }
                Room room;
                lock (gate)
                {
                    do { room = new Room(MakeCode()); } while (!rooms.TryAdd(room.Code, room));
                    room.Host = client;
                    room.Members.Add(client);
                    client.Room = room;
                    client.Id = "host";
                }
                await client.Send(new { type = "created", room = room.Code, id = client.Id });
                continue;
            }

            if (type == "join")
            {
                if (client.Room is not null) { await client.Send(new { type = "error", message = "already-in-room" }); continue; }
                var code = ((string?)msg["room"] ?? "").Trim().ToUpperInvariant();
                if (!rooms.TryGetValue(code, out var room)) { await client.Send(new { type = "error", message = "room-not-found" }); continue; }
                string id = Guid.NewGuid().ToString("N")[..8];
                lock (gate)
                {
                    if (!rooms.TryGetValue(code, out var foundRoom) || foundRoom != room || room.Host is null) { room = null!; }
                    else if (room.Members.Count >= 8) { room = null!; }
                    else { client.Room = room; client.Id = id; room.Members.Add(client); }
                }
                if (room is null) { await client.Send(new { type = "error", message = "room-full" }); continue; }
                var name = CleanName((string?)msg["name"]);
                var style = Math.Clamp((int?)msg["style"] ?? 0, 0, 10);
                await client.Send(new { type = "joined", room = code, id, name, style });
                if (room.Host is not null)
                {
                    await room.Host.Send(new { type = "join", id, name, style });
                }
                continue;
            }

            var current = client.Room;
            if (current is null) { await client.Send(new { type = "error", message = "not-in-room" }); continue; }
            if (type == "input" && current.Host != client)
            {
                var hostMessage = (JsonObject)msg.DeepClone();
                hostMessage["id"] = client.Id;
                if (current.Host is not null) await current.Host.SendNode(hostMessage);
            }
            else if (type == "state" && current.Host == client)
            {
                Player[] members;
                lock (gate) members = current.Members.ToArray();
                foreach (var member in members)
                    if (member != client) await member.SendNode(msg);
            }
            else if (type == "reset" && current.Host != client && current.Host is not null)
            {
                await current.Host.Send(new { type = "reset", id = client.Id });
            }
            else if (type == "rename" && current.Host != client)
            {
                var hostMessage = new JsonObject { ["type"] = "rename", ["id"] = client.Id, ["name"] = CleanName((string?)msg["name"]) };
                if (current.Host is not null) await current.Host.SendNode(hostMessage);
            }
            else if (type == "style")
            {
                var style = Math.Clamp((int?)msg["style"] ?? 0, 0, 10);
                var styleMessage = new JsonObject { ["type"] = "style", ["id"] = client.Id, ["style"] = style, ["name"] = CleanName((string?)msg["name"]) };
                if (current.Host == client)
                {
                    Player[] members;
                    lock (gate) members = current.Members.ToArray();
                    foreach (var member in members) if (member != client) await member.SendNode(styleMessage);
                }
                else if (current.Host is not null) await current.Host.SendNode(styleMessage);
            }
            else if (type == "action" && current.Host != client && current.Host is not null)
            {
                var action = (string?)msg["action"];
                if (action is "purr" or "stretch" or "sleep")
                    await current.Host.Send(new { type = "action", id = client.Id, action });
            }
        }
    }
    catch (OperationCanceledException) { }
    catch (WebSocketException) { }
    finally
    {
        var room = client.Room;
        if (room is not null)
        {
            Player[] recipients = [];
            var wasHost = room.Host == client;
            lock (gate)
            {
                room.Members.Remove(client);
                client.Room = null;
                if (wasHost)
                {
                    rooms.TryRemove(room.Code, out _);
                    recipients = room.Members.ToArray();
                    foreach (var member in recipients) member.Room = null;
                    room.Members.Clear();
                }
            }
            if (wasHost)
            {
                foreach (var member in recipients) await member.Send(new { type = "host-left" });
            }
            else if (room.Host is not null && room.Host.Socket.State == WebSocketState.Open)
            {
                await room.Host.Send(new { type = "leave", id = client.Id });
            }
        }
        if (socket.State is WebSocketState.Open or WebSocketState.CloseReceived)
        {
            try { await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None); }
            catch (WebSocketException) { }
        }
    }
});

await app.RunAsync();

static string MakeCode()
{
    const string chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return string.Create(6, chars, (span, alphabet) =>
    {
        Span<byte> random = stackalloc byte[6];
        System.Security.Cryptography.RandomNumberGenerator.Fill(random);
        for (var i = 0; i < span.Length; i++) span[i] = alphabet[random[i] % alphabet.Length];
    });
}

static string CleanName(string? name)
{
    var clean = new string((name ?? "猫猫朋友").Where(c => !char.IsControl(c) && c is not '<' and not '>').Take(12).ToArray()).Trim();
    return clean.Length == 0 ? "猫猫朋友" : clean;
}

static async Task<string?> ReadText(WebSocket socket, CancellationToken cancellationToken)
{
    var buffer = new byte[4096];
    using var stream = new MemoryStream();
    WebSocketReceiveResult result;
    do
    {
        result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), cancellationToken);
        if (result.MessageType == WebSocketMessageType.Close) return null;
        if (result.MessageType != WebSocketMessageType.Text || stream.Length + result.Count > 32 * 1024) return null;
        stream.Write(buffer, 0, result.Count);
    } while (!result.EndOfMessage);
    return Encoding.UTF8.GetString(stream.ToArray());
}

sealed class Room(string code)
{
    public string Code { get; } = code;
    public Player? Host { get; set; }
    public List<Player> Members { get; } = [];
}

sealed class Player(WebSocket socket)
{
    readonly SemaphoreSlim sendLock = new(1, 1);
    public WebSocket Socket { get; } = socket;
    public Room? Room { get; set; }
    public string Id { get; set; } = "";

    public Task Send(object message) => SendRaw(System.Text.Json.JsonSerializer.Serialize(message));
    public Task SendNode(JsonNode message) => SendRaw(message.ToJsonString());

    async Task SendRaw(string text)
    {
        if (Socket.State != WebSocketState.Open) return;
        var bytes = Encoding.UTF8.GetBytes(text);
        await sendLock.WaitAsync();
        try
        {
            if (Socket.State == WebSocketState.Open)
                await Socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, CancellationToken.None);
        }
        catch (WebSocketException) { }
        finally { sendLock.Release(); }
    }
}
