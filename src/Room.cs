using System.Net.WebSockets;
using System.Text.Json;
using System.Threading.Channels;

sealed class Room
{
    readonly Dictionary<string, Peer> peers = new();
    readonly Lock gate = new();

    // All state transitions happen under gate. Only the per-peer writer touches SendAsync.
    sealed class Peer(WebSocket socket)
    {
        public readonly string Id = Guid.NewGuid().ToString("N");
        public string Name = "";
        public Transfer? Active;
        readonly Channel<(byte[], WebSocketMessageType)> queue =
            Channel.CreateBounded<(byte[], WebSocketMessageType)>(32);

        public void Notify(object data) => Send(JsonSerializer.SerializeToUtf8Bytes(data), WebSocketMessageType.Text);
        public void Send(byte[] data, WebSocketMessageType type)
        {
            if (!queue.Writer.TryWrite((data, type))) socket.Abort();
        }
        public async Task Write(CancellationToken token)
        {
            try
            {
                await foreach (var (data, type) in queue.Reader.ReadAllAsync(token))
                    await socket.SendAsync(data.AsMemory(), type, true, token);
            }
            catch (Exception e) when (e is WebSocketException or OperationCanceledException or ObjectDisposedException)
            {
                socket.Abort();
            }
        }
    }

    sealed class Transfer(Peer sender, Peer receiver, long size)
    {
        public readonly Peer From = sender, To = receiver;
        public long Remaining = size;
        public bool Accepted, AwaitingAck;

        public void Finish(string type)
        {
            From.Active = To.Active = null;
            From.Notify(new { type });
            To.Notify(new { type });
        }
    }

    void Publish()
    {
        var list = peers.Values.Select(p => new { id = p.Id, name = p.Name }).ToArray();
        foreach (var p in peers.Values) p.Notify(new { type = "peers", self = p.Id, list });
    }

    public async Task Connect(WebSocket socket, string key, CancellationToken aborted)
    {
        var p = new Peer(socket);
        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(aborted);
        lifetime.CancelAfter(TimeSpan.FromSeconds(8));
        var writer = p.Write(lifetime.Token);
        var buffer = new byte[65536];
        try
        {
            while (socket.State == WebSocketState.Open)
            {
                int count = 0;
                ValueWebSocketReceiveResult result;
                do
                {
                    if (count == buffer.Length) return;
                    result = await socket.ReceiveAsync(buffer.AsMemory(count), lifetime.Token);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    count += result.Count;
                } while (!result.EndOfMessage);

                lock (gate)
                {
                    if (p.Name.Length == 0)
                    {
                        using var hello = JsonDocument.Parse(buffer.AsMemory(0, count));
                        var root = hello.RootElement;
                        if (root.GetProperty("key").GetString() != key || peers.Count >= 32)
                        {
                            p.Notify(new { type = "denied" });
                            continue;
                        }
                        var name = root.GetProperty("name").GetString()?.Trim();
                        if (name is not { Length: > 0 and <= 32 } || name.Any(char.IsControl)) return;
                        lifetime.CancelAfter(Timeout.Infinite);
                        p.Name = name;
                        peers.Add(p.Id, p);
                        Publish();
                    }
                    else if (result.MessageType == WebSocketMessageType.Binary)
                    {
                        if (p.Active is not { Accepted: true, AwaitingAck: false } t ||
                            p != t.From || count == 0 || count > t.Remaining) return;
                        t.Remaining -= count;
                        t.AwaitingAck = true;
                        t.To.Send(buffer[..count], WebSocketMessageType.Binary);
                    }
                    else
                    {
                        using var message = JsonDocument.Parse(buffer.AsMemory(0, count));
                        Handle(p, message.RootElement);
                    }
                }
            }
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or JsonException
            or InvalidOperationException or KeyNotFoundException or FormatException or ObjectDisposedException) { }
        finally
        {
            lock (gate)
            {
                p.Active?.Finish("cancel");
                if (peers.Remove(p.Id)) Publish();
            }
            lifetime.Cancel();
            await writer;
        }
    }

    void Handle(Peer p, JsonElement message)
    {
        var type = message.GetProperty("type").GetString();
        var t = p.Active;
        if (type == "offer")
        {
            var id = message.GetProperty("to").GetString() ?? "";
            var size = message.GetProperty("size").GetInt64();
            var name = message.GetProperty("name").GetString();
            var text = message.GetProperty("text").GetBoolean();
            if (t != null || !peers.TryGetValue(id, out var other) || other == p || other.Active != null ||
                size < 0 || size > (text ? 65536 : 268435456) || name is not { Length: > 0 and <= 255 })
            {
                p.Notify(new { type = "busy" });
                return;
            }
            p.Active = other.Active = new Transfer(p, other, size);
            other.Notify(new { type, from = p.Name, name, size, text });
        }
        else if (t != null)
        {
            if (type == "cancel") t.Finish("cancel");
            else if (type == "accept" && p == t.To && !t.Accepted)
            {
                t.Accepted = true;
                t.From.Notify(new { type });
                if (t.Remaining == 0) t.Finish("done");
            }
            else if (type == "ack" && p == t.To && t.AwaitingAck)
            {
                t.AwaitingAck = false;
                if (t.Remaining == 0) t.Finish("done");
                else t.From.Notify(new { type });
            }
        }
    }
}
