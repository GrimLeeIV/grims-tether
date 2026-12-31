using System.Runtime.InteropServices;
using System.Text.Json;

namespace GrimsTether;

/// <summary>
/// Translations for the few words the PC itself shows (tray, notifications, startup errors).
/// They come from the same web/lang files the phones use; English is the key and needs no file.
/// Everything sent to phones stays English here: each phone translates it into its own language.
/// </summary>
public static class Lang
{
    public static readonly string[] Codes = { "en", "zh", "es", "pt", "fr", "de", "it", "pl", "ru", "tr", "id", "ja", "ko" };
    static Dictionary<string, string> words = new();
    static string loaded = "en";

    /// <param name="code">A language code, or empty to follow the system.</param>
    public static void Use(string? code)
    {
        var c = Codes.Contains(code) ? code! : System();
        if (c == loaded) return;
        try
        {
            words = c == "en" ? new() : JsonSerializer.Deserialize<Dictionary<string, string>>(
                File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "web", "lang", c + ".json"))) ?? new();
            loaded = c;
        }
        catch (Exception ex) { Log.Write($"language {c}: {ex.Message}"); }
    }

    public static string T(string english, params (string Name, object Value)[] vars)
    {
        var s = words.GetValueOrDefault(english, english);
        foreach (var (n, v) in vars) s = s.Replace("{" + n + "}", v.ToString());
        return s;
    }

    static string System()
    {
        if (OperatingSystem.IsWindows())
            return (GetUserDefaultUILanguage() & 0x3FF) switch
            {
                0x04 => "zh", 0x0A => "es", 0x16 => "pt", 0x0C => "fr", 0x07 => "de", 0x10 => "it", 0x15 => "pl",
                0x19 => "ru", 0x1F => "tr", 0x21 => "id", 0x11 => "ja", 0x12 => "ko", _ => "en",
            };
        foreach (var name in new[] { "LC_ALL", "LC_MESSAGES", "LANG" })
        {
            var v = Environment.GetEnvironmentVariable(name);
            if (string.IsNullOrEmpty(v)) continue;
            var c = v.Split('_', '.', '-')[0].ToLowerInvariant();
            return Codes.Contains(c) ? c : "en";
        }
        return "en";
    }

    [DllImport("kernel32.dll")] static extern ushort GetUserDefaultUILanguage();
}
