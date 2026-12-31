using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace GrimsTether;

/// <summary>A folder the host shares. Clients address files as (root name, relative path).</summary>
public sealed class Root
{
    public string Name { get; set; } = "";
    public string Path { get; set; } = "";
}

/// <summary>A paired device. Only a hash of its secret is stored.</summary>
public sealed class Device
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Hash { get; set; } = "";
    public bool Admin { get; set; }
    public DateTime Created { get; set; }
    public DateTime LastSeen { get; set; }
}

public sealed class Config
{
    public int Port { get; set; } = 47800;
    public List<Root> Roots { get; set; } = new();
    public List<Device> Devices { get; set; } = new();
    public string SigningKey { get; set; } = "";
    /// <summary>Optional full path to ffmpeg; empty means "find it on PATH".</summary>
    public string Ffmpeg { get; set; } = "";
    /// <summary>Language of the tray and notifications ("de", "ja"…); empty follows the system. Phones pick their own.</summary>
    public string Language { get; set; } = "";
    /// <summary>Off by default: only LAN, Tailscale and loopback addresses may connect.</summary>
    public bool AllowAnyNetwork { get; set; }

    /// <summary>Every read or write of Roots/Devices happens under this lock.</summary>
    [JsonIgnore] public static readonly object Gate = new();
    [JsonIgnore] public static string Dir { get; } = ResolveDir();
    [JsonIgnore] public bool FirstRun { get; private set; }
    /// <summary>True for a copy running with its own GRIMS_TETHER_DIR.</summary>
    [JsonIgnore] public static bool Separate => !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("GRIMS_TETHER_DIR"));
    static string FilePath => System.IO.Path.Combine(Dir, "config.json");
    static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    static string ResolveDir()
    {
        // For trying things out beside the real install: a separate folder means separate devices and settings.
        var custom = Environment.GetEnvironmentVariable("GRIMS_TETHER_DIR");
        if (!string.IsNullOrEmpty(custom)) return Directory.CreateDirectory(custom).FullName;
        string baseDir;
        if (OperatingSystem.IsWindows())
            baseDir = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        else
        {
            var xdg = Environment.GetEnvironmentVariable("XDG_CONFIG_HOME");
            baseDir = string.IsNullOrEmpty(xdg)
                ? System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config")
                : xdg;
        }
        var dir = System.IO.Path.Combine(baseDir, OperatingSystem.IsWindows() ? "Grim's Tether" : "grims-tether");
        Directory.CreateDirectory(dir);
        if (!OperatingSystem.IsWindows())
            try { File.SetUnixFileMode(dir, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute); } catch { }
        return dir;
    }

    public static Config Load()
    {
        Config c;
        bool first = !File.Exists(FilePath);
        try
        {
            c = first ? new Config() : JsonSerializer.Deserialize<Config>(File.ReadAllText(FilePath), Json) ?? new Config();
        }
        catch (Exception ex)
        {
            // Keep the unreadable file for inspection rather than silently losing paired devices.
            Log.Write("config.json unreadable, starting fresh: " + ex.Message);
            try { File.Copy(FilePath, FilePath + ".bad", true); } catch { }
            c = new Config();
            first = true;
        }
        c.FirstRun = first;
        if (string.IsNullOrEmpty(c.SigningKey))
            c.SigningKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        if (c.Port is < 1024 or > 65535) c.Port = 47800;
        if (c.Roots.Count == 0) c.Roots.Add(DefaultRoot());
        c.Save();
        return c;
    }

    static Root DefaultRoot()
    {
        var p = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "SHARED");
        Directory.CreateDirectory(p);
        return new Root { Name = "SHARED", Path = p };
    }

    public void Save()
    {
        lock (Gate)
        {
            var tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(this, Json));
            if (!OperatingSystem.IsWindows())
                try { File.SetUnixFileMode(tmp, UnixFileMode.UserRead | UnixFileMode.UserWrite); } catch { }
            File.Move(tmp, FilePath, true);
        }
    }
}

public static class Log
{
    static readonly object Gate = new();
    static string PathOf => System.IO.Path.Combine(Config.Dir, "tether.log");

    public static void Write(string msg)
    {
        try
        {
            lock (Gate)
            {
                var fi = new FileInfo(PathOf);
                if (fi.Exists && fi.Length > 1_000_000) File.Move(PathOf, PathOf + ".old", true);
                File.AppendAllText(PathOf, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {msg}{Environment.NewLine}");
            }
        }
        catch { }
    }
}
