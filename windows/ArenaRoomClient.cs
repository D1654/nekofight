using System;
using System.Collections.Generic;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

/// WebSocket link to the tiny room relay in ../server. The owner simulates a match and relays snapshots.
sealed class ArenaRoomClient : IDisposable
{
    readonly ClientWebSocket socket = new ClientWebSocket();
    readonly CancellationTokenSource stopped = new CancellationTokenSource();
    readonly SemaphoreSlim sendLock = new SemaphoreSlim(1, 1);
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 };
    Task receive;
    public event Action<Dictionary<string, object>> Message;
    public event Action Disconnected;

    public async Task Connect(string address)
    {
        var uri = new Uri(address.Trim(), UriKind.Absolute);
        if (uri.Scheme != "ws" && uri.Scheme != "wss") throw new ArgumentException("地址必须以 ws:// 或 wss:// 开头。");
        await socket.ConnectAsync(uri, stopped.Token).ConfigureAwait(false);
        receive = Task.Run(ReceiveLoop);
    }

    public async Task Send(IDictionary<string, object> message)
    {
        if (socket.State != WebSocketState.Open) return;
        var data = Encoding.UTF8.GetBytes(json.Serialize(message));
        await sendLock.WaitAsync(stopped.Token).ConfigureAwait(false);
        try
        {
            if (socket.State == WebSocketState.Open)
                await socket.SendAsync(new ArraySegment<byte>(data), WebSocketMessageType.Text, true, stopped.Token).ConfigureAwait(false);
        }
        finally { sendLock.Release(); }
    }

    async Task ReceiveLoop()
    {
        try
        {
            var buffer = new byte[4096];
            while (socket.State == WebSocketState.Open && !stopped.IsCancellationRequested)
            {
                using (var body = new MemoryStream())
                {
                    WebSocketReceiveResult part;
                    do
                    {
                        part = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), stopped.Token).ConfigureAwait(false);
                        if (part.MessageType == WebSocketMessageType.Close) return;
                        if (part.MessageType != WebSocketMessageType.Text || body.Length + part.Count > 64 * 1024) return;
                        body.Write(buffer, 0, part.Count);
                    } while (!part.EndOfMessage);
                    var value = json.DeserializeObject(Encoding.UTF8.GetString(body.ToArray())) as Dictionary<string, object>;
                    if (value != null) Message?.Invoke(value);
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
        catch (ObjectDisposedException) { }
        finally { if (!stopped.IsCancellationRequested) Disconnected?.Invoke(); }
    }

    public void Dispose()
    {
        if (stopped.IsCancellationRequested) return;
        stopped.Cancel();
        try { if (socket.State == WebSocketState.Open) socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None).Wait(250); }
        catch { }
        socket.Dispose();
        sendLock.Dispose();
        stopped.Dispose();
    }
}
