using System.Diagnostics;
using System.Runtime.InteropServices;

namespace GrimsTether;

/// <summary>OS-specific bits: opening things, the Recycle Bin, the clipboard, locking.</summary>
public static class Platform
{
    public static string OsName => OperatingSystem.IsWindows() ? "Windows" : OperatingSystem.IsLinux() ? "Linux" : "Other";

    public static void OpenUrl(string url)
    {
        if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        else Spawn("xdg-open", url);
    }

    /// <summary>Opens a file or folder with this PC's default app.</summary>
    public static void OpenPath(string path)
    {
        if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo(path) { UseShellExecute = true });
        else Spawn("xdg-open", path);
    }

    /// <summary>Shows the item selected in the file manager.</summary>
    public static void Reveal(string path)
    {
        if (OperatingSystem.IsWindows())
        {
            var psi = new ProcessStartInfo("explorer.exe") { UseShellExecute = false };
            psi.ArgumentList.Add("/select," + path);
            Process.Start(psi);
        }
        else if (Which("dbus-send") != null)
        {
            Spawn("dbus-send", "--session", "--dest=org.freedesktop.FileManager1", "--type=method_call",
                "/org/freedesktop/FileManager1", "org.freedesktop.FileManager1.ShowItems",
                "array:string:" + new Uri(path).AbsoluteUri, "string:");
        }
        else Spawn("xdg-open", Path.GetDirectoryName(path) ?? path);
    }

    public static void MoveToTrash(string path)
    {
        if (OperatingSystem.IsWindows())
        {
            var op = new SHFILEOPSTRUCT
            {
                wFunc = FO_DELETE,
                pFrom = path + "\0\0",
                fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI,
            };
            int rc = SHFileOperation(ref op);
            if (rc != 0 || op.fAnyOperationsAborted) throw new IOException($"Couldn't move '{Path.GetFileName(path)}' to the Recycle Bin (code {rc}).");
            return;
        }
        if (Which("gio") != null) { RunChecked("gio", "trash", "--", path); return; }
        if (Which("kioclient6") != null) { RunChecked("kioclient6", "move", path, "trash:/"); return; }
        if (Which("kioclient5") != null) { RunChecked("kioclient5", "move", path, "trash:/"); return; }
        throw new IOException("No trash tool found (install glib2 for 'gio').");
    }

    public static void LockScreen()
    {
        if (OperatingSystem.IsWindows()) { LockWorkStation(); return; }
        Spawn("loginctl", "lock-session");
    }

    // ---------------------------------------------------------------- clipboard

    public static string GetClipboard()
    {
        if (OperatingSystem.IsWindows())
        {
#if WINDOWS
            string text = "";
            OnSta(() => { text = System.Windows.Forms.Clipboard.ContainsText() ? System.Windows.Forms.Clipboard.GetText() : ""; });
            return text;
#else
            return "";
#endif
        }
        if (Environment.GetEnvironmentVariable("WAYLAND_DISPLAY") != null && Which("wl-paste") != null)
            return RunOut("wl-paste", "--no-newline") ?? "";
        if (Which("xclip") != null) return RunOut("xclip", "-selection", "clipboard", "-o") ?? "";
        if (Which("xsel") != null) return RunOut("xsel", "--clipboard", "--output") ?? "";
        throw new IOException("No clipboard tool found (install wl-clipboard or xclip).");
    }

    public static void SetClipboard(string text)
    {
        if (OperatingSystem.IsWindows())
        {
#if WINDOWS
            OnSta(() =>
            {
                for (int i = 0; i < 5; i++)
                {
                    try
                    {
                        if (text.Length == 0) System.Windows.Forms.Clipboard.Clear();
                        else System.Windows.Forms.Clipboard.SetText(text);
                        return;
                    }
                    catch (ExternalException) { Thread.Sleep(60); }
                }
                throw new IOException("The clipboard is busy. Try again.");
            });
#endif
            return;
        }
        if (Environment.GetEnvironmentVariable("WAYLAND_DISPLAY") != null && Which("wl-copy") != null) { RunIn(text, "wl-copy"); return; }
        if (Which("xclip") != null) { RunIn(text, "xclip", "-selection", "clipboard"); return; }
        if (Which("xsel") != null) { RunIn(text, "xsel", "--clipboard", "--input"); return; }
        throw new IOException("No clipboard tool found (install wl-clipboard or xclip).");
    }

    static void OnSta(Action a)
    {
        Exception? err = null;
        var t = new Thread(() => { try { a(); } catch (Exception ex) { err = ex; } });
        if (OperatingSystem.IsWindows()) t.SetApartmentState(ApartmentState.STA);
        t.Start();
        t.Join();
        if (err != null) throw err;
    }

    // ---------------------------------------------------------------- autostart (Windows)

    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    public static bool StartsWithWindows
    {
        get
        {
            if (!OperatingSystem.IsWindows()) return false;
            using var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(RunKey);
            return k?.GetValue("GrimsTether") is string;
        }
        set
        {
            if (!OperatingSystem.IsWindows()) return;
            using var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) k.SetValue("GrimsTether", $"\"{Environment.ProcessPath}\" --tray");
            else k.DeleteValue("GrimsTether", false);
        }
    }

    // ---------------------------------------------------------------- process helpers

    public static string? Which(string exe)
    {
        foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            try
            {
                var p = Path.Combine(dir.Trim('"'), exe);
                if (File.Exists(p)) return p;
                if (OperatingSystem.IsWindows() && File.Exists(p + ".exe")) return p + ".exe";
            }
            catch { }
        }
        return null;
    }

    static void Spawn(string exe, params string[] args)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false };
        foreach (var a in args) psi.ArgumentList.Add(a);
        Process.Start(psi)?.Dispose();
    }

    static void RunChecked(string exe, params string[] args)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, RedirectStandardError = true, RedirectStandardOutput = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new IOException($"Couldn't start {exe}.");
        var err = p.StandardError.ReadToEnd();
        p.StandardOutput.ReadToEnd();
        p.WaitForExit(15000);
        if (p.ExitCode != 0) throw new IOException($"{exe} failed: {err.Trim()}");
    }

    public static string? RunOut(string exe, params string[] args)
    {
        try
        {
            var psi = new ProcessStartInfo(exe) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true };
            foreach (var a in args) psi.ArgumentList.Add(a);
            using var p = Process.Start(psi);
            if (p == null) return null;
            var errTask = p.StandardError.ReadToEndAsync();
            var outTask = p.StandardOutput.ReadToEndAsync();
            if (!p.WaitForExit(8000)) { try { p.Kill(true); } catch { } return null; }
            errTask.Wait(1000);
            return p.ExitCode == 0 ? outTask.Result : null;
        }
        catch { return null; }
    }

    static void RunIn(string input, string exe, params string[] args)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, RedirectStandardInput = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new IOException($"Couldn't start {exe}.");
        p.StandardInput.Write(input);
        p.StandardInput.Close();
        if (!p.WaitForExit(5000) || p.ExitCode != 0) throw new IOException($"{exe} couldn't set the clipboard.");
    }

    // ---------------------------------------------------------------- Win32

    const uint FO_DELETE = 3;
    const ushort FOF_SILENT = 0x0004, FOF_NOCONFIRMATION = 0x0010, FOF_ALLOWUNDO = 0x0040, FOF_NOERRORUI = 0x0400;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SHFILEOPSTRUCT
    {
        public IntPtr hwnd;
        public uint wFunc;
        public string pFrom;
        public string? pTo;
        public ushort fFlags;
        [MarshalAs(UnmanagedType.Bool)] public bool fAnyOperationsAborted;
        public IntPtr hNameMappings;
        public string? lpszProgressTitle;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHFileOperation(ref SHFILEOPSTRUCT op);

    [DllImport("user32.dll")]
    static extern bool LockWorkStation();
}
