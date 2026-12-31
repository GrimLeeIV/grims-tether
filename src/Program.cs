using System.Net.Sockets;

namespace GrimsTether;

public static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        bool trayOnly = args.Contains("--tray");
#if WINDOWS
        if (!Config.Separate) StartMenu.Ensure(Environment.ProcessPath!);
        using var mutex = new Mutex(true, Tray.SignalName("Single"), out bool first);
        if (!first)
        {
            // Already running: ask it to open its window instead of starting twice.
            try { using var ev = EventWaitHandle.OpenExisting(Tray.SignalName("Open")); ev.Set(); } catch { }
            return 0;
        }
#endif
        Config? cfg = null;
        TetherHost host;
        try
        {
            cfg = Config.Load();
            Lang.Use(cfg.Language);
            host = new TetherHost(cfg);
            host.Start();
        }
        catch (Exception ex)
        {
            var msg = ex is IOException && ex.InnerException is SocketException || ex.Message.Contains("address already in use", StringComparison.OrdinalIgnoreCase)
                ? Lang.T("Port {port} is already in use. Is Grim's Tether already running? Otherwise change \"Port\" in {file}.", ("port", cfg?.Port ?? 47800), ("file", Path.Combine(Config.Dir, "config.json")))
                : ex.Message;
            Log.Write("startup failed: " + ex);
            Fatal(msg);
            return 1;
        }

#if WINDOWS
        Tray.Run(host, openNow: !trayOnly || cfg.FirstRun);
#else
        Console.WriteLine($"Grim's Tether {TetherHost.Version} is running on port {cfg.Port}.");
        Console.WriteLine($"Shared: {string.Join(", ", cfg.Roots.Select(r => r.Path))}");
        var (code, _, _) = host.Auth.PairCode();
        Console.WriteLine($"Pairing code right now: {code} (the host page shows the current one).");
        var ticket = host.Auth.NewLocalTicket();
        Console.WriteLine($"Open on this PC: {host.LocalUrl}/auth/local?t={ticket}&go=host");
        if (!trayOnly) { try { Platform.OpenUrl($"{host.LocalUrl}/auth/local?t={ticket}&go=host"); } catch { } }
        host.Auth.Paired += name =>
        {
            Console.WriteLine($"New device paired: {name}");
            if (Platform.Which("notify-send") != null)
                Task.Run(() => Platform.RunOut("notify-send", "--app-name=Grim's Tether", Lang.T("New device paired"), Lang.T("{name} can now control this PC. Not you? Revoke it on the This PC page.", ("name", name))));
        };
        using var done = new ManualResetEventSlim();
        AppDomain.CurrentDomain.ProcessExit += (_, _) => done.Set();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; done.Set(); };
        done.Wait();
#endif
        host.Stop();
        return 0;
    }

    static void Fatal(string msg)
    {
#if WINDOWS
        System.Windows.Forms.MessageBox.Show(msg, "Grim's Tether", System.Windows.Forms.MessageBoxButtons.OK, System.Windows.Forms.MessageBoxIcon.Error);
#else
        Console.Error.WriteLine("Grim's Tether: " + msg);
#endif
    }
}
