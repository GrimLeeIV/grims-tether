using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security;
using System.Text;
using System.Xml.Linq;

namespace GrimsTether;

/// <summary>
/// Finds DLNA/UPnP media renderers (smart TVs, projectors, "screen mirroring"
/// receiver apps) and tells them to play a file straight from this PC. The
/// renderer pulls the original file, so it plays at full resolution and in its
/// real orientation instead of a phone-sized re-stream.
/// </summary>
public sealed class Dlna
{
    public sealed record Renderer(string Id, string Name, string ControlUrl, string ServiceType, IPAddress Address);

    readonly ConcurrentDictionary<string, Renderer> known = new();
    static readonly HttpClient Http = new(new SocketsHttpHandler { ConnectTimeout = TimeSpan.FromSeconds(4) }) { Timeout = TimeSpan.FromSeconds(8) };

    public IReadOnlyCollection<Renderer> Known => known.Values.ToList();
    public Renderer? Get(string id) => known.TryGetValue(id, out var r) ? r : null;

    public async Task<List<Renderer>> Discover(TimeSpan wait)
    {
        const string search =
            "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\n" +
            "ST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n";
        var target = new IPEndPoint(IPAddress.Parse("239.255.255.250"), 1900);
        var locations = new ConcurrentDictionary<string, byte>();

        var listeners = Net.LocalIPv4().Select(local => Task.Run(async () =>
        {
            try
            {
                using var udp = new UdpClient(new IPEndPoint(local.Ip, 0));
                udp.Client.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.MulticastTimeToLive, 2);
                var bytes = Encoding.ASCII.GetBytes(search);
                for (int i = 0; i < 2; i++) { await udp.SendAsync(bytes, bytes.Length, target); await Task.Delay(150); }
                using var cts = new CancellationTokenSource(wait);
                while (!cts.IsCancellationRequested)
                {
                    var r = await udp.ReceiveAsync(cts.Token);
                    var loc = Header(Encoding.ASCII.GetString(r.Buffer), "LOCATION");
                    if (loc != null && Uri.TryCreate(loc, UriKind.Absolute, out var u) && u.Scheme == "http") locations.TryAdd(loc, 0);
                }
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { Log.Write($"ssdp on {local.Ip}: {ex.Message}"); }
        })).ToList();
        await Task.WhenAll(listeners);

        var found = await Task.WhenAll(locations.Keys.Select(Describe));
        foreach (var r in found.Where(r => r != null)) known[r!.Id] = r!;
        return found.Where(r => r != null).Select(r => r!).GroupBy(r => r.Id).Select(g => g.First()).ToList();
    }

    static string? Header(string response, string name)
    {
        foreach (var line in response.Split("\r\n"))
        {
            int c = line.IndexOf(':');
            if (c > 0 && line[..c].Trim().Equals(name, StringComparison.OrdinalIgnoreCase)) return line[(c + 1)..].Trim();
        }
        return null;
    }

    static async Task<Renderer?> Describe(string location)
    {
        try
        {
            var xml = XDocument.Parse(await Http.GetStringAsync(location));
            var all = xml.Descendants().ToList();
            string? V(XElement e, string local) => e.Elements().FirstOrDefault(x => x.Name.LocalName == local)?.Value?.Trim();

            var service = all.Where(e => e.Name.LocalName == "service")
                             .FirstOrDefault(s => (V(s, "serviceType") ?? "").Contains(":AVTransport:", StringComparison.OrdinalIgnoreCase));
            if (service == null) return null;
            var device = service.Ancestors().First(a => a.Name.LocalName == "device");
            var name = V(device, "friendlyName") ?? "Media renderer";
            var udn = V(device, "UDN") ?? location;
            var baseUrl = all.FirstOrDefault(e => e.Name.LocalName == "URLBase")?.Value?.Trim();
            var control = new Uri(new Uri(string.IsNullOrEmpty(baseUrl) ? location : baseUrl), V(service, "controlURL") ?? "/");
            var addr = IPAddress.TryParse(control.Host, out var a) ? a : (await Dns.GetHostAddressesAsync(control.Host)).First();
            return new Renderer(udn, name, control.ToString(), V(service, "serviceType")!, addr);
        }
        catch (Exception ex)
        {
            Log.Write($"dlna describe {location}: {ex.Message}");
            return null;
        }
    }

    async Task<XDocument> Soap(Renderer r, string action, string args)
    {
        var body =
            "<?xml version=\"1.0\" encoding=\"utf-8\"?>" +
            "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">" +
            $"<s:Body><u:{action} xmlns:u=\"{r.ServiceType}\"><InstanceID>0</InstanceID>{args}</u:{action}></s:Body></s:Envelope>";
        using var req = new HttpRequestMessage(HttpMethod.Post, r.ControlUrl) { Content = new StringContent(body, Encoding.UTF8) };
        req.Content.Headers.ContentType = MediaTypeHeaderValue.Parse("text/xml; charset=\"utf-8\"");
        req.Headers.TryAddWithoutValidation("SOAPACTION", $"\"{r.ServiceType}#{action}\"");
        using var resp = await Http.SendAsync(req);
        var text = await resp.Content.ReadAsStringAsync();
        if (!resp.IsSuccessStatusCode)
        {
            var desc = text.Length > 0 ? TryErrorDescription(text) : null;
            throw new IOException($"{r.Name} refused {action} ({(int)resp.StatusCode}{(desc != null ? ": " + desc : "")}).");
        }
        return text.Length > 0 ? XDocument.Parse(text) : new XDocument();
    }

    static string? TryErrorDescription(string xml)
    {
        try { return XDocument.Parse(xml).Descendants().FirstOrDefault(e => e.Name.LocalName == "errorDescription")?.Value; }
        catch { return null; }
    }

    public async Task Play(Renderer r, string url, string title, string mime, long size)
    {
        string cls = mime.StartsWith("image/") ? "object.item.imageItem.photo"
                   : mime.StartsWith("audio/") ? "object.item.audioItem.musicTrack"
                   : "object.item.videoItem";
        var u = SecurityElement.Escape(url);
        var didl =
            "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" " +
            "xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\"><item id=\"0\" parentID=\"-1\" restricted=\"1\">" +
            $"<dc:title>{SecurityElement.Escape(title)}</dc:title><upnp:class>{cls}</upnp:class>" +
            $"<res protocolInfo=\"http-get:*:{mime}:*\" size=\"{size}\">{u}</res></item></DIDL-Lite>";
        try { await Soap(r, "Stop", ""); } catch { /* many renderers refuse Stop when idle */ }
        await Soap(r, "SetAVTransportURI", $"<CurrentURI>{u}</CurrentURI><CurrentURIMetaData>{SecurityElement.Escape(didl)}</CurrentURIMetaData>");
        await Soap(r, "Play", "<Speed>1</Speed>");
    }

    public Task Pause(Renderer r) => Soap(r, "Pause", "");
    public Task Resume(Renderer r) => Soap(r, "Play", "<Speed>1</Speed>");
    public Task Stop(Renderer r) => Soap(r, "Stop", "");

    public Task Seek(Renderer r, double seconds)
    {
        var t = TimeSpan.FromSeconds(Math.Max(0, seconds));
        return Soap(r, "Seek", $"<Unit>REL_TIME</Unit><Target>{(int)t.TotalHours}:{t.Minutes:D2}:{t.Seconds:D2}</Target>");
    }

    public async Task<object> Status(Renderer r)
    {
        var info = await Soap(r, "GetTransportInfo", "");
        var pos = await Soap(r, "GetPositionInfo", "");
        string? Find(XDocument d, string n) => d.Descendants().FirstOrDefault(e => e.Name.LocalName == n)?.Value;
        return new
        {
            state = Find(info, "CurrentTransportState") ?? "UNKNOWN",
            time = ParseTime(Find(pos, "RelTime")),
            duration = ParseTime(Find(pos, "TrackDuration")),
        };
    }

    static double ParseTime(string? s)
    {
        if (string.IsNullOrEmpty(s) || s.StartsWith("NOT_IMPLEMENTED")) return 0;
        var p = s.Split(':');
        if (p.Length != 3) return 0;
        double.TryParse(p[0], System.Globalization.CultureInfo.InvariantCulture, out var h);
        double.TryParse(p[1], System.Globalization.CultureInfo.InvariantCulture, out var m);
        double.TryParse(p[2], System.Globalization.CultureInfo.InvariantCulture, out var sec);
        return h * 3600 + m * 60 + sec;
    }
}
