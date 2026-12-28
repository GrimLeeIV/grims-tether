using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

namespace GrimsTether;

/// <summary>
/// The live connection every open client keeps (one WebSocket each). It carries
/// mouse/keyboard input, the list of connected devices, cast commands, playback
/// control, and "here's a file for you" offers between devices.
/// </summary>
public sealed class Hub
{
    public sealed class Client
    {
        public string Id { get; } = Auth.B64Url(System.Security.Cryptography.RandomNumberGenerator.GetBytes(6));
        public required Device Device { get; init; }
        public required WebSocket Ws { get; init; }
        public string Name { get; set; } = "";
        public bool Screen { get; set; }
        public string Kind { get; set; } = "";
        public readonly SemaphoreSlim SendLock = new(1, 1);
        public readonly HashSet<char> HeldButtons = new();
        public readonly HashSet<string> HeldKeys = new();
    }

    sealed record DlnaSession(string Root, List<string> Items, int Index);

    readonly ConcurrentDictionary<string, Client> clients = new();
    readonly ConcurrentDictionary<string, DlnaSession> dlnaSessions = new();
    readonly InputDriver input;
    readonly Files files;
    readonly Auth auth;
    readonly Dlna dlna;
    readonly Config cfg;
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public event Action? ClientsChanged;
    public int Count => clients.Count;

    public Hub(InputDriver input, Files files, Auth auth, Dlna dlna, Config cfg)
    {
        this.input = input; this.files = files; this.auth = auth; this.dlna = dlna; this.cfg = cfg;
    }

    public IEnumerable<object> ClientList() =>
        clients.Values.Select(c => new { id = c.Id, name = c.Name, screen = c.Screen, kind = c.Kind, device = c.Device.Id });

    /// <summary>Closes the live connections of a device that was just revoked.</summary>
    public void Kick(string deviceId)
    {
        foreach (var c in clients.Values.Where(c => c.Device.Id == deviceId))
            _ = c.Ws.CloseAsync(WebSocketCloseStatus.PolicyViolation, "unpaired", CancellationToken.None).ContinueWith(_ => { });
    }

    public async Task Run(WebSocket ws, Device dev, CancellationToken ct)
    {
        var c = new Client { Device = dev, Ws = ws, Name = dev.Name };
        clients[c.Id] = c;
        try
        {
            await Send(c, new { t = "welcome", id = c.Id, input = input.Available, inputProblem = input.Problem });
            await Broadcast();
            var buf = new byte[16 * 1024];
            using var ms = new MemoryStream();
            while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var r = await ws.ReceiveAsync(buf, ct);
                if (r.MessageType == WebSocketMessageType.Close) break;
                ms.Write(buf, 0, r.Count);
                if (ms.Length > 1 << 20) break;
                if (!r.EndOfMessage) continue;
                if (r.MessageType == WebSocketMessageType.Text)
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(ms.GetBuffer().AsMemory(0, (int)ms.Length));
                        await Handle(c, doc.RootElement);
                    }
                    catch (Exception ex) when (ex is not OperationCanceledException)
                    {
                        await Send(c, new { t = "err", msg = Friendly(ex) });
                    }
                }
                ms.SetLength(0);
            }
        }
        catch (WebSocketException) { }
        catch (OperationCanceledException) { }
        finally
        {
            clients.TryRemove(c.Id, out _);
            // Never leave a mouse button or modifier stuck down because a phone dropped off Wi-Fi.
            lock (c.HeldButtons) input.ReleaseAll(c.HeldButtons.ToList(), c.HeldKeys.ToList());
            try { await Broadcast(); } catch { }
            try { if (ws.State == WebSocketState.Open) await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None); } catch { }
        }
    }

    static string Friendly(Exception ex) => ex switch
    {
        FileNotFoundException or DirectoryNotFoundException => "That file or folder doesn't exist anymore.",
        UnauthorizedAccessException => ex.Message,
        HttpRequestException or TaskCanceledException => "The device didn't answer.",
        _ => ex.Message,
    };

    static string S(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
    static double N(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
    static bool B(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;

    async Task Handle(Client c, JsonElement m)
    {
        switch (S(m, "t"))
        {
            case "m": input.Move((int)N(m, "x"), (int)N(m, "y")); break;
            case "b":
            {
                char b = (S(m, "b") + "l")[0];
                bool down = B(m, "d");
                lock (c.HeldButtons) { if (down) c.HeldButtons.Add(b); else c.HeldButtons.Remove(b); }
                input.Button(b, down);
                break;
            }
            case "c": input.Click((S(m, "b") + "l")[0], Math.Max(1, (int)N(m, "n"))); break;
            case "s": input.Scroll((int)N(m, "y"), (int)N(m, "x")); break;
            case "k":
            {
                var key = S(m, "k");
                if (key.Length == 0 || key.Length > 20) break;
                if (m.TryGetProperty("d", out var d))
                {
                    bool down = d.ValueKind == JsonValueKind.True;
                    lock (c.HeldButtons) { if (down) c.HeldKeys.Add(key); else c.HeldKeys.Remove(key); }
                    input.KeyState(key, down);
                }
                else
                {
                    var mods = m.TryGetProperty("m", out var ma) && ma.ValueKind == JsonValueKind.Array
                        ? ma.EnumerateArray().Select(x => x.GetString() ?? "").ToList() : new List<string>();
                    input.Combo(key, mods);
                }
                break;
            }
            case "txt": input.Text(S(m, "s")); break;
            case "alttab": input.AltTab(B(m, "back")); break;
            case "hello":
                c.Name = Auth.CleanName(S(m, "name"), c.Device.Name);
                c.Screen = B(m, "screen");
                c.Kind = S(m, "kind") is var k && k.Length <= 12 ? k : "";
                await Broadcast();
                break;
            case "cast": await Cast(c, m); break;
            case "ctl": await Control(c, m); break;
            case "state":
            {
                // A screen reports its playback state; everyone else gets it for their remote.
                var payload = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(m.GetRawText(), Json) ?? new();
                payload["t"] = JsonSerializer.SerializeToElement("state", Json);
                payload["id"] = JsonSerializer.SerializeToElement(c.Id, Json);
                foreach (var o in clients.Values.Where(o => o.Id != c.Id)) await Send(o, payload);
                break;
            }
            case "offer": await Offer(c, m); break;
            case "cam":
            {
                // Remote trigger for a device running the Capture camera (shoot, record, lock…).
                if (!clients.TryGetValue(S(m, "target"), out var cam)) throw new IOException("That camera isn't connected anymore.");
                var a = S(m, "a");
                if (a.Length == 0 || a.Length > 20) break;
                object? val = m.TryGetProperty("v", out var v) ? v.Clone() : null;
                await Send(cam, new { t = "cam", a, v = val, from = c.Id, fromName = c.Name });
                break;
            }
            case "camstate":
            {
                // A camera reports its status (mode, shots, recording, battery); every other device gets it.
                var payload = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(m.GetRawText(), Json) ?? new();
                payload["t"] = JsonSerializer.SerializeToElement("camstate", Json);
                payload["id"] = JsonSerializer.SerializeToElement(c.Id, Json);
                foreach (var o in clients.Values.Where(o => o.Id != c.Id)) await Send(o, payload);
                break;
            }
            case "camframe":
            {
                // A small live preview frame from a camera, sent only to the devices that asked to watch it.
                var d = S(m, "d");
                if (d.Length == 0 || d.Length > 600_000 || !m.TryGetProperty("to", out var to) || to.ValueKind != JsonValueKind.Array) break;
                int n = 0;
                foreach (var id in to.EnumerateArray())
                {
                    if (++n > 8) break;
                    if (id.ValueKind == JsonValueKind.String && id.GetString() != c.Id && clients.TryGetValue(id.GetString()!, out var w))
                        await Send(w, new { t = "camframe", id = c.Id, d });
                }
                break;
            }
            case "ping": await Send(c, new { t = "pong" }); break;
        }
    }

    object Item(string root, string rel, TimeSpan life)
    {
        var full = files.Resolve(root, rel);
        if (!File.Exists(full)) throw new FileNotFoundException();
        var name = Path.GetFileName(full);
        return new
        {
            name,
            path = Files.Norm(rel),
            kind = Files.Kind(name),
            mime = Files.Mime(name),
            size = new FileInfo(full).Length,
            url = "/c/" + auth.Sign(root, Files.Norm(rel), life) + "/" + Uri.EscapeDataString(name),
        };
    }

    async Task Cast(Client from, JsonElement m)
    {
        var target = S(m, "target");
        var root = S(m, "r");
        var list = m.TryGetProperty("list", out var l) && l.ValueKind == JsonValueKind.Array
            ? l.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Length > 0).Take(2000).ToList()
            : new List<string> { S(m, "p") };
        int index = Math.Clamp((int)N(m, "i"), 0, Math.Max(0, list.Count - 1));
        if (list.Count == 0 || list[0].Length == 0) throw new ArgumentException("Nothing to cast.");

        if (target == "pc")
        {
            Platform.OpenPath(files.Resolve(root, list[index]));
            await Send(from, new { t = "toast", msg = "Opened on " + Environment.MachineName });
            return;
        }
        if (target.StartsWith("dlna:"))
        {
            var r = dlna.Get(target[5..]) ?? throw new IOException("That TV/projector isn't known anymore. Scan again.");
            dlnaSessions[r.Id] = new DlnaSession(root, list, index);
            await PlayDlna(r, root, list[index]);
            await Send(from, new { t = "toast", msg = "Sent to " + r.Name });
            return;
        }
        if (!clients.TryGetValue(target, out var to)) throw new IOException("That device isn't connected anymore.");
        var life = TimeSpan.FromHours(12);
        // Skip files that vanished since the list was made instead of failing the whole slideshow.
        var items = new List<object>();
        int newIndex = 0;
        for (int k = 0; k < list.Count; k++)
        {
            try
            {
                if (k == index) newIndex = items.Count;
                items.Add(Item(root, list[k], life));
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }
        if (items.Count == 0) throw new FileNotFoundException();
        await Send(to, new { t = "play", items, i = Math.Min(newIndex, items.Count - 1), from = from.Name, fromId = from.Id, root });
        await Send(from, new { t = "toast", msg = "Sent to " + to.Name });
    }

    async Task PlayDlna(Dlna.Renderer r, string root, string rel)
    {
        var full = files.Resolve(root, rel);
        var name = Path.GetFileName(full);
        var local = Net.LocalAddressToward(r.Address) ?? throw new IOException("This PC has no network route to " + r.Name);
        var url = $"http://{local}:{cfg.Port}/c/{auth.Sign(root, Files.Norm(rel), TimeSpan.FromHours(12))}/{Uri.EscapeDataString(name)}";
        await dlna.Play(r, url, name, Files.Mime(name), new FileInfo(full).Length);
    }

    async Task Control(Client from, JsonElement m)
    {
        var target = S(m, "target");
        var a = S(m, "a");
        if (target.StartsWith("dlna:"))
        {
            var r = dlna.Get(target[5..]) ?? throw new IOException("That TV/projector isn't known anymore. Scan again.");
            switch (a)
            {
                case "pause": await dlna.Pause(r); break;
                case "play": await dlna.Resume(r); break;
                case "stop": await dlna.Stop(r); break;
                case "seek": await dlna.Seek(r, N(m, "v")); break;
                case "next":
                case "prev":
                    if (dlnaSessions.TryGetValue(r.Id, out var s) && s.Items.Count > 0)
                    {
                        int i = (s.Index + (a == "next" ? 1 : -1) + s.Items.Count) % s.Items.Count;
                        dlnaSessions[r.Id] = s with { Index = i };
                        await PlayDlna(r, s.Root, s.Items[i]);
                    }
                    break;
                case "status":
                    await Send(from, new { t = "dlnaState", id = target, state = await dlna.Status(r) });
                    break;
            }
            return;
        }
        if (target == "pc")
        {
            // "Remote" for whatever is playing on the PC: media keys.
            switch (a)
            {
                case "pause": case "play": input.Combo("PlayPause", Array.Empty<string>()); break;
                case "next": input.Combo("Next", Array.Empty<string>()); break;
                case "prev": input.Combo("Prev", Array.Empty<string>()); break;
                case "stop": input.Combo("Stop", Array.Empty<string>()); break;
            }
            return;
        }
        if (clients.TryGetValue(target, out var to))
            await Send(to, new { t = "ctl", a, v = N(m, "v"), from = from.Id });
    }

    async Task Offer(Client from, JsonElement m)
    {
        var target = S(m, "target");
        if (!clients.TryGetValue(target, out var to)) throw new IOException("That device isn't connected anymore.");
        var root = S(m, "r");
        var item = Item(root, S(m, "p"), TimeSpan.FromHours(24));
        await Send(to, new { t = "offer", item, root, from = from.Name });
        await Send(from, new { t = "toast", msg = "Offered to " + to.Name });
    }

    public async Task Broadcast()
    {
        var list = ClientList().ToList();
        foreach (var c in clients.Values) await Send(c, new { t = "clients", list });
        try { ClientsChanged?.Invoke(); } catch { }
    }

    static async Task Send(Client c, object msg)
    {
        if (c.Ws.State != WebSocketState.Open) return;
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(msg, Json));
        if (!await c.SendLock.WaitAsync(TimeSpan.FromSeconds(5))) return;
        try { await c.Ws.SendAsync(bytes, WebSocketMessageType.Text, true, CancellationToken.None); }
        catch { }
        finally { c.SendLock.Release(); }
    }
}
