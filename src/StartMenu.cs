namespace GrimsTether;

/// <summary>Keeps a "Grim's Tether" entry in the Start menu, which is what Windows search looks through.</summary>
public static class StartMenu
{
    public static string DefaultFolder => Environment.GetFolderPath(Environment.SpecialFolder.Programs);

    /// <summary>
    /// Creates the shortcut when it's missing, or repoints it when the app was moved.
    /// A shortcut whose target still exists is left alone.
    /// </summary>
    public static void Ensure(string exe, string? folder = null)
    {
        if (!OperatingSystem.IsWindows()) return;
        try
        {
            var type = Type.GetTypeFromProgID("WScript.Shell");
            if (type == null) return;
            var lnk = Path.Combine(folder ?? DefaultFolder, "Grim's Tether.lnk");
            dynamic shell = Activator.CreateInstance(type)!;
            dynamic s = shell.CreateShortcut(lnk); // loads the existing one if there is one
            if (File.Exists(lnk) && File.Exists((string)s.TargetPath)) return;
            s.TargetPath = exe;
            s.WorkingDirectory = Path.GetDirectoryName(exe);
            s.IconLocation = exe + ",0";
            s.Description = "Mouse, keyboard, files and casting for your own devices";
            s.Save();
        }
        catch (Exception ex) { Log.Write("Start menu shortcut: " + ex.Message); }
    }
}
