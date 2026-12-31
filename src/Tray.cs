#if WINDOWS
using System.Drawing;
using System.Windows.Forms;

namespace GrimsTether;

/// <summary>The Windows tray icon. All real UI lives in the browser page it opens.</summary>
static class Tray
{
    /// <summary>One running copy per settings folder.</summary>
    public static string SignalName(string what) =>
        @"Local\GrimsTether." + what + (Config.Separate ? "." + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(Config.Dir)))[..12] : "");

    public static void Run(TetherHost host, bool openNow)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);

        var ui = new Control();
        ui.CreateControl(); // gives us a handle to marshal onto the UI thread

        var icon = new NotifyIcon
        {
            Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!) ?? SystemIcons.Application,
            Text = "Grim's Tether",
            Visible = true,
        };

        var menu = new ContextMenuStrip { Renderer = new DarkRenderer(), ShowImageMargin = false, ShowCheckMargin = true, Font = new Font("Segoe UI", 9.5f) };
        var open = new ToolStripMenuItem("Open Grim's Tether", null, (_, _) => host.OpenAdmin()) { Font = new Font("Segoe UI", 9.5f, FontStyle.Bold) };
        var pair = new ToolStripMenuItem("Pair a phone…", null, (_, _) => host.OpenAdmin("host"));
        var folder = new ToolStripMenuItem("Open shared folder", null, (_, _) =>
        {
            var r = host.Files.Roots().FirstOrDefault();
            if (r != null) Platform.OpenPath(r.Path);
        });
        var startup = new ToolStripMenuItem("Start with Windows") { CheckOnClick = true, Checked = Platform.StartsWithWindows };
        startup.CheckedChanged += (_, _) => Platform.StartsWithWindows = startup.Checked;
        var quit = new ToolStripMenuItem("Quit", null, (_, _) => Application.ExitThread());
        menu.Items.AddRange(new ToolStripItem[] { open, pair, folder, new ToolStripSeparator(), startup, new ToolStripSeparator(), quit });
        void Translate()
        {
            open.Text = Lang.T("Open Grim's Tether");
            pair.Text = Lang.T("Pair a phone…");
            folder.Text = Lang.T("Open shared folder");
            startup.Text = Lang.T("Start with Windows");
            quit.Text = Lang.T("Quit");
        }
        Translate();
        menu.Opening += (_, _) => { Translate(); startup.Checked = Platform.StartsWithWindows; };
        icon.ContextMenuStrip = menu;
        icon.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) host.OpenAdmin(); };

        void UpdateTip()
        {
            int n = host.Hub.Count;
            var tip = n == 0 ? Lang.T("Grim's Tether · waiting for devices") : Lang.T("Grim's Tether · {n} connected", ("n", n));
            if (ui.IsHandleCreated) ui.BeginInvoke(() => icon.Text = tip.Length > 63 ? tip[..63] : tip);
        }
        host.Hub.ClientsChanged += UpdateTip;
        UpdateTip();

        // So nobody can pair without you noticing. Clicking it opens the device list.
        icon.BalloonTipClicked += (_, _) => host.OpenAdmin("host");
        host.Auth.Paired += name =>
        {
            if (ui.IsHandleCreated) ui.BeginInvoke(() => icon.ShowBalloonTip(10000, Lang.T("New device paired"), Lang.T("{name} can now control this PC. Not you? Click here and revoke it.", ("name", name)), ToolTipIcon.Warning));
        };

        // A second launch of the exe signals this event instead of starting again.
        using var openSignal = new EventWaitHandle(false, EventResetMode.AutoReset, SignalName("Open"));
        var stop = new CancellationTokenSource();
        var watcher = new Thread(() =>
        {
            var handles = new WaitHandle[] { openSignal, stop.Token.WaitHandle };
            while (WaitHandle.WaitAny(handles) == 0)
                ui.BeginInvoke(() => host.OpenAdmin());
        }) { IsBackground = true };
        watcher.Start();

        if (openNow) host.OpenAdmin(host.Cfg.FirstRun ? "host" : "");
        if (host.Cfg.FirstRun)
            icon.ShowBalloonTip(6000, Lang.T("Grim's Tether is running"), Lang.T("It lives here in the tray. Scan the QR code in your browser to pair your phone."), ToolTipIcon.Info);

        Application.Run();

        stop.Cancel();
        icon.Visible = false;
        icon.Dispose();
    }

    sealed class DarkRenderer : ToolStripProfessionalRenderer
    {
        public DarkRenderer() : base(new DarkColors()) { RoundedEdges = false; }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
        {
            e.TextColor = Color.FromArgb(232, 234, 242);
            base.OnRenderItemText(e);
        }

        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e)
        {
            var r = e.ImageRectangle;
            using var p = new Pen(Color.FromArgb(167, 139, 250), 2);
            e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            e.Graphics.DrawLines(p, new[] { new Point(r.Left + 3, r.Top + r.Height / 2), new Point(r.Left + r.Width / 2 - 1, r.Bottom - 4), new Point(r.Right - 3, r.Top + 4) });
        }
    }

    sealed class DarkColors : ProfessionalColorTable
    {
        static readonly Color Bg = Color.FromArgb(18, 20, 28), Hover = Color.FromArgb(37, 42, 58), Line = Color.FromArgb(37, 42, 58);
        public override Color ToolStripDropDownBackground => Bg;
        public override Color MenuBorder => Line;
        public override Color MenuItemBorder => Hover;
        public override Color MenuItemSelected => Hover;
        public override Color MenuItemSelectedGradientBegin => Hover;
        public override Color MenuItemSelectedGradientEnd => Hover;
        public override Color SeparatorDark => Line;
        public override Color SeparatorLight => Bg;
        public override Color ImageMarginGradientBegin => Bg;
        public override Color ImageMarginGradientMiddle => Bg;
        public override Color ImageMarginGradientEnd => Bg;
        public override Color CheckBackground => Bg;
        public override Color CheckSelectedBackground => Hover;
        public override Color CheckPressedBackground => Hover;
    }
}
#endif
