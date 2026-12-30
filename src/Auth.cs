using System.Net;
using System.Security.Cryptography;
using System.Text;

namespace GrimsTether;

/// <summary>
/// Pairing codes, device cookies, one-time local admin tickets and signed file links.
///
/// * A new device proves it's yours by typing the 6-digit code shown on the host.
///   A code only exists after the host page showed one, works once and lasts 5 minutes.
///   Five wrong guesses kill it and pause pairing: 30 s, then doubling up to 15 minutes.
/// * A paired device holds a cookie "id.secret"; the host stores only SHA-256(secret).
/// * The PC itself gets admin through a one-time ticket the tray opens in the browser.
/// * Players that can't send cookies (DLNA renderers, other apps) get HMAC-signed,
///   expiring links to exactly one file.
/// </summary>
public sealed class Auth
{
    public const string Cookie = "gt";
    static readonly TimeSpan CodeLife = TimeSpan.FromMinutes(5);

    readonly Config cfg;
    readonly byte[] key;
    readonly object gate = new();
    string code = "";
    DateTime codeExpires;
    int fails, lockouts;
    DateTime lockedUntil;
    readonly Dictionary<string, DateTime> tickets = new();

    /// <summary>Raised with the device's name when a new (non-host) device pairs.</summary>
    public event Action<string>? Paired;

    public Auth(Config cfg)
    {
        this.cfg = cfg;
        key = Convert.FromBase64String(cfg.SigningKey);
    }

    // ---------------------------------------------------------------- pairing code

    public (string Code, int SecondsLeft, int LockedFor) PairCode()
    {
        lock (gate)
        {
            var now = DateTime.UtcNow;
            if (code.Length == 0 || now >= codeExpires) NewCode();
            return (code, (int)Math.Ceiling((codeExpires - now).TotalSeconds),
                    Math.Max(0, (int)Math.Ceiling((lockedUntil - now).TotalSeconds)));
        }
    }

    void NewCode()
    {
        code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        codeExpires = DateTime.UtcNow + CodeLife;
    }

    /// <returns>null on success, otherwise a message for the user.</returns>
    public string? TryPair(string attempt)
    {
        lock (gate)
        {
            var now = DateTime.UtcNow;
            if (now < lockedUntil)
                return $"Too many wrong codes. Try again in {(int)Math.Ceiling((lockedUntil - now).TotalSeconds)} s with the new code.";
            if (code.Length == 0 || now >= codeExpires) { code = ""; return "That code expired. On the PC, choose Pair a phone to get a new one."; }

            attempt = new string((attempt ?? "").Where(char.IsDigit).ToArray());
            bool ok = attempt.Length == 6 &&
                      CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(attempt), Encoding.ASCII.GetBytes(code));
            if (ok) { code = ""; fails = lockouts = 0; return null; }
            if (++fails >= 5)
            {
                fails = 0;
                code = "";
                int wait = Math.Min(30 << Math.Min(lockouts++, 5), 900);
                lockedUntil = now.AddSeconds(wait);
                Log.Write($"pairing locked for {wait} s after 5 wrong codes");
                return $"Too many wrong codes. Pairing is paused for {(wait < 60 ? wait + " s" : wait / 60 + " min")} and the code changed.";
            }
            return "Wrong code.";
        }
    }

    // ---------------------------------------------------------------- devices

    public (Device Device, string Cookie) Issue(string name, bool admin)
    {
        var secret = B64Url(RandomNumberGenerator.GetBytes(32));
        var now = DateTime.UtcNow;
        var dev = new Device
        {
            Id = B64Url(RandomNumberGenerator.GetBytes(9)),
            Name = CleanName(name, admin ? "This PC" : "Device"),
            Hash = Sha(secret),
            Admin = admin,
            Created = now,
            LastSeen = now,
        };
        lock (Config.Gate) cfg.Devices.Add(dev);
        cfg.Save();
        Log.Write($"paired {(admin ? "admin " : "")}device '{dev.Name}' ({dev.Id})");
        if (!admin) { try { Paired?.Invoke(dev.Name); } catch { } }
        return (dev, dev.Id + "." + secret);
    }

    public Device? Check(string? cookie)
    {
        if (string.IsNullOrEmpty(cookie)) return null;
        int dot = cookie.IndexOf('.');
        if (dot <= 0 || dot == cookie.Length - 1) return null;
        var id = cookie[..dot];
        var hash = Encoding.ASCII.GetBytes(Sha(cookie[(dot + 1)..]));
        Device? dev;
        lock (Config.Gate) dev = cfg.Devices.FirstOrDefault(d => d.Id == id);
        if (dev == null || !CryptographicOperations.FixedTimeEquals(hash, Encoding.ASCII.GetBytes(dev.Hash))) return null;

        var now = DateTime.UtcNow;
        if (now - dev.LastSeen > TimeSpan.FromMinutes(10))
        {
            dev.LastSeen = now;
            try { cfg.Save(); } catch { }
        }
        return dev;
    }

    public bool Revoke(string id)
    {
        bool removed;
        lock (Config.Gate) removed = cfg.Devices.RemoveAll(d => d.Id == id) > 0;
        if (removed) { cfg.Save(); Log.Write($"revoked device {id}"); }
        return removed;
    }

    public bool Rename(string id, string name)
    {
        lock (Config.Gate)
        {
            var d = cfg.Devices.FirstOrDefault(x => x.Id == id);
            if (d == null) return false;
            d.Name = CleanName(name, d.Name);
        }
        cfg.Save();
        return true;
    }

    // ---------------------------------------------------------------- local admin tickets

    public string NewLocalTicket()
    {
        var t = B64Url(RandomNumberGenerator.GetBytes(24));
        lock (gate)
        {
            var now = DateTime.UtcNow;
            foreach (var k in tickets.Where(kv => kv.Value < now).Select(kv => kv.Key).ToList()) tickets.Remove(k);
            tickets[t] = now.AddMinutes(2);
        }
        return t;
    }

    public bool UseLocalTicket(string? t)
    {
        if (string.IsNullOrEmpty(t)) return false;
        lock (gate)
        {
            if (!tickets.Remove(t, out var exp)) return false;
            return exp > DateTime.UtcNow;
        }
    }

    // ---------------------------------------------------------------- signed links

    public string Sign(string root, string path, TimeSpan life)
    {
        var exp = DateTimeOffset.UtcNow.Add(life).ToUnixTimeSeconds();
        var payload = Encoding.UTF8.GetBytes($"{root}\n{path}\n{exp}");
        return B64Url(payload) + "." + B64Url(Mac(payload));
    }

    public (string Root, string Path)? Verify(string token)
    {
        try
        {
            int dot = token.IndexOf('.');
            if (dot <= 0) return null;
            var payload = FromB64Url(token[..dot]);
            var mac = FromB64Url(token[(dot + 1)..]);
            if (!CryptographicOperations.FixedTimeEquals(mac, Mac(payload))) return null;
            var parts = Encoding.UTF8.GetString(payload).Split('\n');
            if (parts.Length != 3 || !long.TryParse(parts[2], out var exp)) return null;
            if (DateTimeOffset.UtcNow.ToUnixTimeSeconds() > exp) return null;
            return (parts[0], parts[1]);
        }
        catch { return null; }
    }

    byte[] Mac(byte[] data) => HMACSHA256.HashData(key, data);

    // ---------------------------------------------------------------- helpers

    public static string CleanName(string? name, string fallback)
    {
        var s = new string((name ?? "").Where(c => !char.IsControl(c)).ToArray()).Trim();
        if (s.Length > 40) s = s[..40];
        return s.Length == 0 ? fallback : s;
    }

    static string Sha(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s)));

    public static string B64Url(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    static byte[] FromB64Url(string s)
    {
        s = s.Replace('-', '+').Replace('_', '/');
        return Convert.FromBase64String(s + new string('=', (4 - s.Length % 4) % 4));
    }
}

public static class Net
{
    /// <summary>Loopback, LAN, link-local, Tailscale (100.64.0.0/10 and fd7a:115c:a1e0::/48 inside fc00::/7).</summary>
    public static bool IsPrivate(IPAddress? ip)
    {
        if (ip == null) return false;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return true;
        if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
        {
            var b = ip.GetAddressBytes();
            return b[0] == 10
                || (b[0] == 172 && b[1] >= 16 && b[1] <= 31)
                || (b[0] == 192 && b[1] == 168)
                || (b[0] == 100 && b[1] >= 64 && b[1] <= 127)
                || (b[0] == 169 && b[1] == 254);
        }
        return ip.IsIPv6LinkLocal || ip.IsIPv6UniqueLocal;
    }

    /// <summary>
    /// True when a proxy (such as `tailscale serve`) passed the request on from an address outside
    /// your own networks. The proxy itself connects from loopback, so this has to be checked separately.
    /// </summary>
    public static bool ForwardedFromOutside(Microsoft.AspNetCore.Http.IHeaderDictionary h)
    {
        if (h.ContainsKey("Tailscale-Funnel-Request")) return true;
        foreach (var line in h["X-Forwarded-For"])
            foreach (var part in (line ?? "").Split(','))
                if (!IPAddress.TryParse(part.Trim(), out var ip) || !IsPrivate(ip)) return true;
        return false;
    }

    public static bool IsLoopback(IPAddress? ip)
    {
        if (ip == null) return false;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        return IPAddress.IsLoopback(ip);
    }

    /// <summary>Up, non-loopback IPv4 addresses of this machine.</summary>
    public static List<(string Iface, IPAddress Ip)> LocalIPv4()
    {
        var list = new List<(string, IPAddress)>();
        foreach (var ni in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces())
        {
            if (ni.OperationalStatus != System.Net.NetworkInformation.OperationalStatus.Up) continue;
            if (ni.NetworkInterfaceType == System.Net.NetworkInformation.NetworkInterfaceType.Loopback) continue;
            foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                if (ua.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
                    list.Add((ni.Name, ua.Address));
        }
        return list;
    }

    /// <summary>The local address the OS would use to reach <paramref name="remote"/>.</summary>
    public static IPAddress? LocalAddressToward(IPAddress remote)
    {
        try
        {
            using var s = new System.Net.Sockets.Socket(remote.AddressFamily, System.Net.Sockets.SocketType.Dgram, System.Net.Sockets.ProtocolType.Udp);
            s.Connect(new IPEndPoint(remote, 9));
            return (s.LocalEndPoint as IPEndPoint)?.Address;
        }
        catch { return null; }
    }
}
