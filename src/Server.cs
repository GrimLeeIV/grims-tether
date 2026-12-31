using System.Diagnostics;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using QRCoder;

namespace GrimsTether;

/// <summary>The web server: the app's pages, its JSON API, signed file links and the live socket.</summary>
public sealed class TetherHost
{
    public const string Version = "1.2.0";
    public Config Cfg { get; }
    public Auth Auth { get; }
    public Files Files { get; }
    public Thumbs Thumbs { get; }
    public Dlna Dlna { get; } = new();
    public Hub Hub { get; }
    public InputDriver Input { get; }
    WebApplication? app;
    string? tsCache;
    DateTime tsCacheAt;

    public string LocalUrl => $"http://localhost:{Cfg.Port}";

    public TetherHost(Config cfg)
    {
        Cfg = cfg;
        Auth = new Auth(cfg);
        Files = new Files(cfg);
        Thumbs = new Thumbs(cfg);
        Input = new InputDriver(InputDriver.Create());
        Hub = new Hub(Input, Files, Auth, Dlna, cfg);
    }

    public void Start()
    {
        app = Build();
        app.StartAsync().GetAwaiter().GetResult();
        Log.Write($"Grim's Tether {Version} listening on port {Cfg.Port}");
    }

    public void Stop()
    {
        try { app?.StopAsync(TimeSpan.FromSeconds(2)).Wait(3000); } catch { }
        Input.Dispose();
    }

    /// <summary>Opens this PC's browser already signed in as the host (one-time ticket).</summary>
    public void OpenAdmin(string view = "")
    {
        var t = Auth.NewLocalTicket();
        Platform.OpenUrl($"{LocalUrl}/auth/local?t={t}" + (view.Length > 0 ? "&go=" + Uri.EscapeDataString(view) : ""));
    }

    // =====================================================================================

    WebApplication Build()
    {
        var web = Path.Combine(AppContext.BaseDirectory, "web");
        var b = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            ContentRootPath = AppContext.BaseDirectory,
            WebRootPath = web,
            Args = Array.Empty<string>(),
        });
        b.Logging.ClearProviders();
        b.WebHost.ConfigureKestrel(k =>
        {
            k.ListenAnyIP(Cfg.Port);
            k.Limits.MaxRequestBodySize = null;
            k.AddServerHeader = false;
        });
        var a = b.Build();

        // 1) Only your own networks: loopback, LAN, Tailscale.
        a.Use(async (ctx, next) =>
        {
            if (!Cfg.AllowAnyNetwork && (!Net.IsPrivate(ctx.Connection.RemoteIpAddress) || Net.ForwardedFromOutside(ctx.Request.Headers)))
            {
                ctx.Response.StatusCode = 403;
                return;
            }
            var h = ctx.Response.Headers;
            h["X-Content-Type-Options"] = "nosniff";
            h["Referrer-Policy"] = "no-referrer";
            h["X-Frame-Options"] = "DENY";
            await next();
        });

        a.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });
        a.UseDefaultFiles();
        a.UseStaticFiles(new StaticFileOptions
        {
            FileProvider = new PhysicalFileProvider(web),
            OnPrepareResponse = s => s.Context.Response.Headers.CacheControl = "no-cache",
        });

        // 2) Everything under /api and /ws needs a paired device; /api/host needs the host itself.
        a.Use(async (ctx, next) =>
        {
            var path = ctx.Request.Path;
            if (!path.StartsWithSegments("/api") && !path.StartsWithSegments("/ws")) { await next(); return; }

            var dev = Auth.Check(ctx.Request.Cookies[Auth.Cookie]);
            bool open = path.Equals("/api/pair") || path.Equals("/api/me");
            if (dev == null && !open) { await Fail(ctx, 401, "Not paired."); return; }
            if (dev != null) ctx.Items["dev"] = dev;
            // Custom header = browsers won't let other websites send it (CSRF guard).
            if (!HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method) && ctx.Request.Headers["X-Tether"] != "1")
            { await Fail(ctx, 403, "Missing request header."); return; }
            if (path.StartsWithSegments("/api/host") && dev?.Admin != true) { await Fail(ctx, 403, "Only the host PC can do that."); return; }

            try { await next(); }
            catch (Exception ex) when (!ctx.Response.HasStarted && ex is not OperationCanceledException)
            {
                int code = ex switch
                {
                    FileNotFoundException or DirectoryNotFoundException => 404,
                    UnauthorizedAccessException => 403,
                    ArgumentException or JsonException or FormatException => 400,
                    IOException => 409,
                    _ => 500,
                };
                if (code == 500) Log.Write($"{ctx.Request.Method} {path}: {ex}");
                await Fail(ctx, code, code == 404 ? "That file or folder doesn't exist anymore." : ex.Message);
            }
        });

        MapAuth(a);
        MapFiles(a);
        MapMisc(a);
        MapHost(a);

        a.Map("/ws", async ctx =>
        {
            if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
            if (!SameOrigin(ctx)) { ctx.Response.StatusCode = 403; return; }
            var ws = await ctx.WebSockets.AcceptWebSocketAsync();
            await Hub.Run(ws, (Device)ctx.Items["dev"]!, ctx.RequestAborted);
        });

        return a;
    }

    static Task Fail(HttpContext ctx, int code, string msg)
    {
        ctx.Response.StatusCode = code;
        return ctx.Response.WriteAsJsonAsync(new { error = msg });
    }

    static Device Dev(HttpContext ctx) => (Device)ctx.Items["dev"]!;

    static bool IsHttps(HttpContext ctx) =>
        ctx.Request.IsHttps || string.Equals(ctx.Request.Headers["X-Forwarded-Proto"], "https", StringComparison.OrdinalIgnoreCase);

    static bool SameOrigin(HttpContext ctx)
    {
        var origin = ctx.Request.Headers.Origin.ToString();
        if (origin.Length == 0) return true; // not a browser
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var o)) return false;
        var host = ctx.Request.Host.Value ?? "";
        var fwd = ctx.Request.Headers["X-Forwarded-Host"].ToString();
        return o.Authority.Equals(host, StringComparison.OrdinalIgnoreCase)
            || (fwd.Length > 0 && o.Authority.Equals(fwd, StringComparison.OrdinalIgnoreCase));
    }

    void SetCookie(HttpContext ctx, string value) =>
        ctx.Response.Cookies.Append(Auth.Cookie, value, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Secure = IsHttps(ctx),
            Path = "/",
            Expires = DateTimeOffset.UtcNow.AddYears(10),
            IsEssential = true,
        });

    object Me(Device d) => new
    {
        paired = true,
        device = new { id = d.Id, name = d.Name, admin = d.Admin },
        host = Environment.MachineName,
        os = Platform.OsName,
        version = Version,
        roots = Files.Roots().Select(r => r.Name),
        input = Input.Available,
        inputProblem = Input.Problem,
        thumbs = Thumbs.Ffmpeg != null,
    };

    static async Task<JsonElement> Body(HttpContext ctx)
    {
        using var doc = await JsonDocument.ParseAsync(ctx.Request.Body, cancellationToken: ctx.RequestAborted);
        return doc.RootElement.Clone();
    }

    static string Str(JsonElement e, string n) => e.TryGetProperty(n, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    // ------------------------------------------------------------------- pairing

    void MapAuth(WebApplication a)
    {
        a.MapGet("/api/me", (HttpContext ctx) =>
            ctx.Items["dev"] is Device d ? Results.Json(Me(d)) : Results.Json(new { paired = false, host = Environment.MachineName }, statusCode: 401));

        a.MapPost("/api/pair", async (HttpContext ctx) =>
        {
            var body = await Body(ctx);
            var err = Auth.TryPair(Str(body, "code"));
            if (err != null) return Results.Json(new { error = err }, statusCode: 403);
            var (dev, cookie) = Auth.Issue(Str(body, "name"), admin: false);
            SetCookie(ctx, cookie);
            _ = Hub.Broadcast();
            return Results.Json(Me(dev));
        });

        a.MapPost("/api/unpair", (HttpContext ctx) =>
        {
            var d = Dev(ctx);
            Auth.Revoke(d.Id);
            ctx.Response.Cookies.Delete(Auth.Cookie);
            Hub.Kick(d.Id);
            return Results.Json(new { ok = true });
        });

        // One-time link the tray opens on this PC. Rejected if it came through a proxy.
        a.MapGet("/auth/local", (HttpContext ctx) =>
        {
            var go = ctx.Request.Query["go"].ToString();
            var dest = "/" + (go.Length > 0 && go.All(char.IsLetter) ? "#" + go : "");
            bool direct = Net.IsLoopback(ctx.Connection.RemoteIpAddress)
                          && !ctx.Request.Headers.ContainsKey("X-Forwarded-For")
                          && !ctx.Request.Headers.ContainsKey("Tailscale-User-Login");
            if (Auth.Check(ctx.Request.Cookies[Auth.Cookie]) is { Admin: true }) return Results.Redirect(dest);
            if (!direct || !Auth.UseLocalTicket(ctx.Request.Query["t"]))
                return Results.Content("<meta charset=utf-8><p style='font:16px system-ui'>" + Lang.T("This sign-in link has expired. Use the tray icon → Open Grim's Tether.") + "</p>", "text/html; charset=utf-8");
            var (_, cookie) = Auth.Issue("This PC", admin: true);
            SetCookie(ctx, cookie);
            return Results.Redirect(dest);
        });
    }

    // ------------------------------------------------------------------- files

    void MapFiles(WebApplication a)
    {
        a.MapGet("/api/list", (string? r, string? p) => Results.Json(Files.List(r, p)));

        // Which files to show on a folder's icon; the page then asks /api/thumb for each.
        a.MapGet("/api/peek", (string? r, string? p) => Results.Json(new { items = Files.Peek(r, p) }));

        a.MapMethods("/api/file", new[] { "GET", "HEAD" }, (HttpContext ctx, string? r, string? p, int? dl) =>
            ServeFile(ctx, Files.Resolve(r, p), dl == 1));

        // Links for players that can't carry the cookie: DLNA renderers, Android "open with" apps.
        a.MapMethods("/c/{token}/{name}", new[] { "GET", "HEAD" }, (HttpContext ctx, string token) =>
        {
            var v = Auth.Verify(token);
            if (v == null) return Results.StatusCode(403);
            string full;
            try { full = Files.Resolve(v.Value.Root, v.Value.Path); } catch { return Results.NotFound(); }
            if (ctx.Request.Headers["getcontentFeatures.dlna.org"] == "1")
            {
                bool image = Files.Kind(full) == "image";
                ctx.Response.Headers["contentFeatures.dlna.org"] = image
                    ? "DLNA.ORG_OP=00;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=00900000000000000000000000000000"
                    : "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";
                ctx.Response.Headers["transferMode.dlna.org"] = image ? "Interactive" : "Streaming";
            }
            return ServeFile(ctx, full, ctx.Request.Query["dl"] == "1");
        });

        a.MapGet("/api/sign", (string? r, string? p) =>
        {
            var full = Files.Resolve(r, p);
            if (!File.Exists(full)) throw new FileNotFoundException();
            var name = Path.GetFileName(full);
            return Results.Json(new { url = "/c/" + Auth.Sign(r!, Files.Norm(p), TimeSpan.FromHours(12)) + "/" + Uri.EscapeDataString(name), mime = Files.Mime(name) });
        });

        a.MapGet("/api/thumb", async (HttpContext ctx, string? r, string? p) =>
        {
            var full = Files.Resolve(r, p);
            var thumb = await Thumbs.Get(full, ctx.RequestAborted);
            if (thumb == null) return Results.NoContent();
            ctx.Response.Headers.CacheControl = "private, max-age=604800";
            return Results.File(thumb, "image/jpeg");
        });

        a.MapGet("/api/zip", async (HttpContext ctx, string? r, string? p) =>
        {
            var dir = Files.Resolve(r, p);
            if (!Directory.Exists(dir)) throw new DirectoryNotFoundException();
            var name = (Path.GetFileName(dir.TrimEnd(Path.DirectorySeparatorChar)) is { Length: > 0 } n ? n : "shared") + ".zip";
            ctx.Response.ContentType = "application/zip";
            ctx.Response.Headers.ContentDisposition = ContentDisposition(name, true);
            var sync = ctx.Features.Get<IHttpBodyControlFeature>();
            if (sync != null) sync.AllowSynchronousIO = true;
            await Task.Run(() => Files.WriteZip(dir, ctx.Response.Body), ctx.RequestAborted);
        });

        a.MapPut("/api/upload", async (HttpContext ctx, string? r, string? p, string? name, long? mtime) =>
        {
            var saved = await Files.Upload(r, p, name, mtime, ctx.Request.Body, ctx.RequestAborted);
            return Results.Json(new { name = saved });
        });

        a.MapPost("/api/mkdir", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            return Results.Json(new { name = Files.Mkdir(Str(b, "r"), Str(b, "p"), Str(b, "name")) });
        });

        a.MapPost("/api/rename", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            return Results.Json(new { name = Files.Rename(Str(b, "r"), Str(b, "p"), Str(b, "name")) });
        });

        a.MapPost("/api/delete", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            var paths = b.TryGetProperty("paths", out var arr) && arr.ValueKind == JsonValueKind.Array
                ? arr.EnumerateArray().Select(x => x.GetString() ?? "").ToList() : new List<string>();
            return Results.Json(new { trashed = Files.Trash(Str(b, "r"), paths) });
        });

        a.MapPost("/api/open", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            var full = Files.Resolve(Str(b, "r"), Str(b, "p"));
            if (!File.Exists(full) && !Directory.Exists(full)) throw new FileNotFoundException();
            if (b.TryGetProperty("reveal", out var rv) && rv.ValueKind == JsonValueKind.True) Platform.Reveal(full);
            else Platform.OpenPath(full);
            return Results.Json(new { ok = true });
        });
    }

    static IResult ServeFile(HttpContext ctx, string full, bool download)
    {
        if (!File.Exists(full)) return Results.NotFound();
        var fi = new FileInfo(full);
        if (download) ctx.Response.Headers.ContentDisposition = ContentDisposition(fi.Name, true);
        ctx.Response.Headers.CacheControl = "private, no-cache";
        var mime = Files.Mime(fi.Name);
        // A web page or SVG from the shared folder must not run as part of this app: no scripts, no access to the sign-in.
        if (mime.Contains("html") || mime.EndsWith("/xml") || mime.EndsWith("+xml"))
            ctx.Response.Headers.ContentSecurityPolicy = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
        return Results.File(full, mime, lastModified: fi.LastWriteTimeUtc, enableRangeProcessing: true);
    }

    static string ContentDisposition(string name, bool attachment)
    {
        var ascii = new string(name.Select(c => c is < (char)32 or > (char)126 or '"' or '\\' ? '_' : c).ToArray());
        return $"{(attachment ? "attachment" : "inline")}; filename=\"{ascii}\"; filename*=UTF-8''{Uri.EscapeDataString(name)}";
    }

    // ------------------------------------------------------------------- misc

    void MapMisc(WebApplication a)
    {
        a.MapGet("/api/clipboard", () => Results.Json(new { text = Platform.GetClipboard() }));

        a.MapPost("/api/clipboard", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            var text = Str(b, "text");
            if (text.Length > 1_000_000) throw new ArgumentException("That's too much text.");
            Platform.SetClipboard(text);
            if (b.TryGetProperty("paste", out var pv) && pv.ValueKind == JsonValueKind.True)
            {
                await Task.Delay(80);
                Input.Combo(OperatingSystem.IsWindows() ? "v" : "v", new[] { "Ctrl" });
            }
            return Results.Json(new { ok = true });
        });

        a.MapPost("/api/lock", () => { Platform.LockScreen(); return Results.Json(new { ok = true }); });

        a.MapGet("/api/dlna", async (int? scan) =>
        {
            var list = scan == 1 ? await Dlna.Discover(TimeSpan.FromSeconds(3)) : Dlna.Known.ToList();
            return Results.Json(list.Select(r => new { id = "dlna:" + r.Id, name = r.Name, address = r.Address.ToString() }));
        });

        a.MapPost("/api/rename-me", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            Auth.Rename(Dev(ctx).Id, Str(b, "name"));
            return Results.Json(new { ok = true });
        });
    }

    // ------------------------------------------------------------------- host (admin)

    void MapHost(WebApplication a)
    {
        a.MapGet("/api/host", async () =>
        {
            var (code, left, locked) = Auth.PairCode();
            var ts = await Tailscale();
            var urls = new List<object>();
            if (ts.Https) urls.Add(new { label = "Tailscale (HTTPS, installable)", url = $"https://{ts.Dns}" });
            if (ts.Dns.Length > 0) urls.Add(new { label = "Tailscale name", url = $"http://{ts.Dns.Split('.')[0]}:{Cfg.Port}" });
            foreach (var ip in ts.Ips) urls.Add(new { label = "Tailscale IP", url = $"http://{ip}:{Cfg.Port}" });
            foreach (var (iface, ip) in Net.LocalIPv4().Where(x => !ts.Ips.Contains(x.Ip.ToString()) && !x.Ip.ToString().StartsWith("169.254.")))
                urls.Add(new { label = "Home network, not encrypted · " + iface, url = $"http://{ip}:{Cfg.Port}" });

            List<object> devices;
            lock (Config.Gate)
                devices = Cfg.Devices.OrderByDescending(d => d.LastSeen)
                    .Select(d => (object)new { id = d.Id, name = d.Name, admin = d.Admin, created = d.Created, lastSeen = d.LastSeen }).ToList();
            return Results.Json(new
            {
                code, secondsLeft = left, lockedFor = locked,
                urls, devices,
                online = Hub.ClientList(),
                roots = Files.Roots(),
                tailscale = new { installed = ts.Installed, dns = ts.Dns, https = ts.Https },
                ffmpeg = Thumbs.Ffmpeg,
                port = Cfg.Port,
                startup = Platform.StartsWithWindows,
                firewall = await Task.Run(FirewallOk),
                firewallWide = fwWide,
                os = Platform.OsName,
            });
        });

        a.MapGet("/api/host/qr", (string? u) =>
        {
            if (string.IsNullOrEmpty(u) || u.Length > 500) return Results.BadRequest();
            using var gen = new QRCodeGenerator();
            using var data = gen.CreateQrCode(u, QRCodeGenerator.ECCLevel.M);
            var svg = new SvgQRCode(data).GetGraphic(8, "#0A0B10", "#FFFFFF", true);
            return Results.Content(svg, "image/svg+xml");
        });

        a.MapPost("/api/host/revoke", async (HttpContext ctx) =>
        {
            var id = Str(await Body(ctx), "id");
            Auth.Revoke(id);
            Hub.Kick(id);
            return Results.Json(new { ok = true });
        });

        a.MapPost("/api/host/rename", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            Auth.Rename(Str(b, "id"), Str(b, "name"));
            return Results.Json(new { ok = true });
        });

        a.MapPost("/api/host/roots", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            var list = new List<Root>();
            foreach (var e in b.GetProperty("roots").EnumerateArray())
            {
                var name = Files.SafeName(Str(e, "name"));
                var path = Str(e, "path").Trim().Trim('"');
                if (!Path.IsPathFullyQualified(path)) throw new ArgumentException($"'{path}' isn't a full folder path.");
                if (!Directory.Exists(path)) throw new DirectoryNotFoundException($"'{path}' doesn't exist.");
                if (list.Any(x => x.Name.Equals(name, StringComparison.OrdinalIgnoreCase))) throw new ArgumentException($"Two folders are both called '{name}'.");
                list.Add(new Root { Name = name, Path = Path.GetFullPath(path) });
            }
            if (list.Count == 0) throw new ArgumentException("Keep at least one shared folder.");
            lock (Config.Gate) Cfg.Roots = list;
            Cfg.Save();
            return Results.Json(new { ok = true });
        });

        a.MapPost("/api/host/startup", async (HttpContext ctx) =>
        {
            var b = await Body(ctx);
            Platform.StartsWithWindows = b.TryGetProperty("on", out var v) && v.ValueKind == JsonValueKind.True;
            return Results.Json(new { on = Platform.StartsWithWindows });
        });

        // Picked on this PC's own page: the tray follows.
        a.MapPost("/api/host/language", async (HttpContext ctx) =>
        {
            var lang = Str(await Body(ctx), "lang");
            if (lang.Length > 0 && !Lang.Codes.Contains(lang)) throw new ArgumentException("Unknown language.");
            Cfg.Language = lang;
            Cfg.Save();
            Lang.Use(lang);
            return Results.Json(new { ok = true });
        });

        a.MapPost("/api/host/open-root", async (HttpContext ctx) =>
        {
            var r = Str(await Body(ctx), "r");
            Platform.OpenPath(Files.Resolve(r, ""));
            return Results.Json(new { ok = true });
        });

        // Adds a firewall rule after the user approves the Windows admin prompt on this PC.
        a.MapPost("/api/host/firewall", async () =>
        {
            if (!OperatingSystem.IsWindows()) throw new IOException("Only needed on Windows.");
            var script = Path.Combine(AppContext.BaseDirectory, "allow-firewall.ps1");
            if (!File.Exists(script)) throw new FileNotFoundException();
            var psi = new ProcessStartInfo("powershell.exe")
            {
                UseShellExecute = true,
                Verb = "runas",
                Arguments = $"-NoProfile -ExecutionPolicy Bypass -File \"{script}\" -Program \"{Environment.ProcessPath}\" -Port {Cfg.Port}",
            };
            try
            {
                using var p = Process.Start(psi);
                if (p != null) await p.WaitForExitAsync();
            }
            catch (System.ComponentModel.Win32Exception) { throw new IOException("The Windows permission prompt was cancelled."); }
            fwCache = null;
            return Results.Json(new { ok = await Task.Run(FirewallOk) == true });
        });

        // Puts the app on https://<pc>.<tailnet>.ts.net (tailnet-only), which lets phones install it as an app.
        a.MapPost("/api/host/tailscale-https", async () =>
        {
            var exe = Platform.Which(OperatingSystem.IsWindows() ? "tailscale.exe" : "tailscale") ?? throw new IOException("Tailscale isn't installed or isn't on PATH.");
            var output = await Task.Run(() => RunAll(exe, "serve", "--bg", Cfg.Port.ToString()));
            tsCache = null;
            return Results.Json(new { output });
        });
    }

    bool? fwCache;
    bool fwWide; // rule from an older version, which also covered public networks
    DateTime fwCacheAt;

    /// <summary>Windows only: is there an inbound rule letting phones reach us? null elsewhere.</summary>
    bool? FirewallOk()
    {
        if (!OperatingSystem.IsWindows()) return null;
        if (fwCache != null && DateTime.UtcNow - fwCacheAt < TimeSpan.FromSeconds(30)) return fwCache;
        try
        {
            fwWide = HasRule("Grim's Tether (app)");
            fwCache = fwWide || HasRule("Grim's Tether (home network)");
        }
        catch { fwCache = null; }
        fwCacheAt = DateTime.UtcNow;
        return fwCache;
    }

    static bool HasRule(string name)
    {
        var psi = new ProcessStartInfo("netsh") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var x in new[] { "advfirewall", "firewall", "show", "rule", "name=" + name }) psi.ArgumentList.Add(x);
        using var p = Process.Start(psi)!;
        p.StandardOutput.ReadToEnd();
        p.WaitForExit(5000);
        return p.ExitCode == 0;
    }

    static string RunAll(string exe, params string[] args)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true };
        foreach (var x in args) psi.ArgumentList.Add(x);
        using var p = Process.Start(psi) ?? throw new IOException("Couldn't start " + exe);
        var err = p.StandardError.ReadToEndAsync();
        var o = p.StandardOutput.ReadToEndAsync();
        if (!p.WaitForExit(20000)) { try { p.Kill(true); } catch { } return "Timed out. Tailscale may be asking you to enable HTTPS in its admin console."; }
        return (o.Result + "\n" + err.Result).Trim();
    }

    sealed record TsInfo(bool Installed, string Dns, List<string> Ips, bool Https);

    async Task<TsInfo> Tailscale()
    {
        var exe = Platform.Which(OperatingSystem.IsWindows() ? "tailscale.exe" : "tailscale");
        if (exe == null) return new TsInfo(false, "", new(), false);
        if (tsCache == null || DateTime.UtcNow - tsCacheAt > TimeSpan.FromSeconds(30))
        {
            tsCache = await Task.Run(() => Platform.RunOut(exe, "status", "--json") ?? "");
            var serve = await Task.Run(() => Platform.RunOut(exe, "serve", "status", "--json") ?? "");
            tsCache += "\u0001" + serve;
            tsCacheAt = DateTime.UtcNow;
        }
        var parts = tsCache.Split('\u0001');
        string dns = ""; var ips = new List<string>(); bool https = false;
        try
        {
            if (parts[0].Length > 0)
            {
                using var doc = JsonDocument.Parse(parts[0]);
                if (doc.RootElement.TryGetProperty("Self", out var self))
                {
                    dns = (self.TryGetProperty("DNSName", out var d) ? d.GetString() ?? "" : "").TrimEnd('.');
                    if (self.TryGetProperty("TailscaleIPs", out var arr))
                        ips = arr.EnumerateArray().Select(x => x.GetString() ?? "").Where(x => x.Contains('.')).ToList();
                }
            }
            if (parts.Length > 1 && parts[1].Contains($":{Cfg.Port}")) https = dns.Length > 0;
        }
        catch { }
        return new TsInfo(true, dns, ips, https);
    }
}
