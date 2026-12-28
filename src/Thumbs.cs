using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;

namespace GrimsTether;

/// <summary>
/// Small JPEG previews made with ffmpeg, cached on disk by (path, size, mtime).
/// Photos are turned upright from their EXIF orientation (ffmpeg doesn't do that
/// for stills); videos use ffmpeg's own rotation handling.
/// </summary>
public sealed class Thumbs
{
    readonly Config cfg;
    readonly string cacheDir;
    readonly SemaphoreSlim slots = new(Math.Clamp(Environment.ProcessorCount / 2, 1, 3));
    string? ffmpeg;
    bool looked;

    public Thumbs(Config cfg)
    {
        this.cfg = cfg;
        cacheDir = Path.Combine(OperatingSystem.IsWindows()
            ? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".cache"),
            OperatingSystem.IsWindows() ? "Grim's Tether\\thumbs" : "grims-tether/thumbs");
        Directory.CreateDirectory(cacheDir);
    }

    public string? Ffmpeg
    {
        get
        {
            if (looked) return ffmpeg;
            looked = true;
            if (!string.IsNullOrEmpty(cfg.Ffmpeg) && File.Exists(cfg.Ffmpeg)) return ffmpeg = cfg.Ffmpeg;
            var exe = OperatingSystem.IsWindows() ? "ffmpeg.exe" : "ffmpeg";
            foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
            {
                try
                {
                    var p = Path.Combine(dir.Trim('"'), exe);
                    if (File.Exists(p)) return ffmpeg = p;
                }
                catch { }
            }
            return null;
        }
    }

    /// <returns>Path of a cached JPEG, or null when no preview can be made.</returns>
    public async Task<string?> Get(string file, CancellationToken ct)
    {
        var kind = Files.Kind(file);
        if (kind is not ("image" or "video")) return null;
        var ff = Ffmpeg;
        if (ff == null) return null;
        var fi = new FileInfo(file);
        if (!fi.Exists) return null;

        var keySrc = $"{fi.FullName}|{fi.Length}|{fi.LastWriteTimeUtc.Ticks}";
        var key = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(keySrc)))[..24];
        var outPath = Path.Combine(cacheDir, key[..2], key + ".jpg");
        if (File.Exists(outPath)) return outPath;
        var failPath = outPath + ".fail";
        if (File.Exists(failPath)) return null;
        Directory.CreateDirectory(Path.GetDirectoryName(outPath)!);

        await slots.WaitAsync(ct);
        try
        {
            if (File.Exists(outPath)) return outPath;
            var tmp = outPath + "." + Environment.CurrentManagedThreadId + ".tmp.jpg";
            bool ok;
            if (kind == "image")
            {
                var orient = Exif.Orientation(file);
                var vf = Exif.Filter(orient) + "scale=360:360:force_original_aspect_ratio=decrease";
                ok = await Run(ff, new[] { "-hide_banner", "-loglevel", "error", "-y", "-noautorotate", "-i", file, "-vf", vf, "-frames:v", "1", "-q:v", "5", tmp }, ct);
            }
            else
            {
                const string vf = "thumbnail=30,scale=360:360:force_original_aspect_ratio=decrease";
                ok = await Run(ff, new[] { "-hide_banner", "-loglevel", "error", "-y", "-ss", "2", "-i", file, "-vf", vf, "-frames:v", "1", "-q:v", "5", tmp }, ct)
                     && new FileInfo(tmp).Length > 0;
                if (!ok)
                    ok = await Run(ff, new[] { "-hide_banner", "-loglevel", "error", "-y", "-i", file, "-vf", vf, "-frames:v", "1", "-q:v", "5", tmp }, ct);
            }
            if (ok && File.Exists(tmp) && new FileInfo(tmp).Length > 0)
            {
                File.Move(tmp, outPath, true);
                return outPath;
            }
            try { File.Delete(tmp); } catch { }
            try { File.WriteAllText(failPath, ""); } catch { }
            return null;
        }
        finally { slots.Release(); }
    }

    static async Task<bool> Run(string exe, string[] args, CancellationToken ct)
    {
        var psi = new ProcessStartInfo(exe)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true,
            RedirectStandardOutput = true,
        };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi);
        if (p == null) return false;
        var drainErr = p.StandardError.ReadToEndAsync(ct);
        var drainOut = p.StandardOutput.ReadToEndAsync(ct);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        try { await p.WaitForExitAsync(timeout.Token); }
        catch (OperationCanceledException)
        {
            try { p.Kill(true); } catch { }
            return false;
        }
        try { await Task.WhenAll(drainErr, drainOut); } catch { }
        return p.ExitCode == 0;
    }
}

/// <summary>Reads the EXIF orientation tag from a JPEG without any image library.</summary>
public static class Exif
{
    public static int Orientation(string path)
    {
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            var head = new byte[2];
            if (fs.Read(head, 0, 2) != 2 || head[0] != 0xFF || head[1] != 0xD8) return 1;
            var buf = new byte[4];
            while (fs.Position < Math.Min(fs.Length, 256 * 1024))
            {
                if (fs.Read(buf, 0, 4) != 4 || buf[0] != 0xFF) return 1;
                int marker = buf[1];
                int len = (buf[2] << 8) | buf[3];
                if (len < 2) return 1;
                if (marker == 0xDA) return 1; // image data: no EXIF before it
                if (marker != 0xE1) { fs.Seek(len - 2, SeekOrigin.Current); continue; }
                var seg = new byte[len - 2];
                if (fs.Read(seg, 0, seg.Length) != seg.Length) return 1;
                if (seg.Length < 14 || seg[0] != 'E' || seg[1] != 'x' || seg[2] != 'i' || seg[3] != 'f') continue;
                int t = 6; // TIFF header
                bool le = seg[t] == 'I';
                int U16(int o) => le ? seg[o] | (seg[o + 1] << 8) : (seg[o] << 8) | seg[o + 1];
                int U32(int o) => le ? seg[o] | (seg[o + 1] << 8) | (seg[o + 2] << 16) | (seg[o + 3] << 24)
                                     : (seg[o] << 24) | (seg[o + 1] << 16) | (seg[o + 2] << 8) | seg[o + 3];
                int ifd = t + U32(t + 4);
                if (ifd + 2 > seg.Length) return 1;
                int count = U16(ifd);
                for (int i = 0; i < count; i++)
                {
                    int e = ifd + 2 + i * 12;
                    if (e + 12 > seg.Length) return 1;
                    if (U16(e) == 0x0112)
                    {
                        int v = U16(e + 8);
                        return v is >= 1 and <= 8 ? v : 1;
                    }
                }
                return 1;
            }
        }
        catch { }
        return 1;
    }

    /// <summary>ffmpeg filter prefix (with trailing comma) that makes an oriented image upright.</summary>
    public static string Filter(int o) => o switch
    {
        2 => "hflip,",
        3 => "hflip,vflip,",
        4 => "vflip,",
        5 => "transpose=0,",
        6 => "transpose=1,",
        7 => "transpose=3,",
        8 => "transpose=2,",
        _ => "",
    };
}
