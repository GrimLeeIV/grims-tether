using System.Runtime.InteropServices;

namespace GrimsTether;

/// <summary>
/// Low-level mouse/keyboard injection. Key names are shared with the web client:
/// Enter Backspace Tab Esc Space Up Down Left Right Home End PageUp PageDown Delete Insert
/// F1-F12 Win Menu PrintScreen CapsLock Ctrl Shift Alt VolumeUp VolumeDown Mute
/// PlayPause Next Prev Stop BrowserBack BrowserForward, and single characters ("a", "5", "/").
/// </summary>
public interface IInputSink : IDisposable
{
    bool Available { get; }
    string? Problem { get; }
    void Move(int dx, int dy);
    /// <param name="b">'l', 'r' or 'm'</param>
    void Button(char b, bool down);
    /// <param name="v">wheel units, 120 = one notch, positive scrolls up</param>
    /// <param name="h">horizontal units, positive scrolls right</param>
    void Scroll(int v, int h);
    bool Key(string name, bool down);
    void Text(string s);
}

/// <summary>
/// Thread-safe front for the sink, plus things built on top: key combos, the
/// held-Alt Alt+Tab switcher, and releasing whatever a disconnected client was holding.
/// </summary>
public sealed class InputDriver : IDisposable
{
    readonly IInputSink sink;
    readonly object gate = new();
    System.Threading.Timer? altTimer;
    bool altHeld;

    public InputDriver(IInputSink sink) => this.sink = sink;
    public bool Available => sink.Available;
    public string? Problem => sink.Problem;

    public void Move(int dx, int dy)
    {
        dx = Math.Clamp(dx, -4000, 4000);
        dy = Math.Clamp(dy, -4000, 4000);
        if (dx == 0 && dy == 0) return;
        lock (gate) sink.Move(dx, dy);
    }

    public void Button(char b, bool down) { lock (gate) sink.Button(b, down); }

    public void Click(char b, int count)
    {
        lock (gate)
            for (int i = 0; i < Math.Clamp(count, 1, 3); i++) { sink.Button(b, true); sink.Button(b, false); }
    }

    public void Scroll(int v, int h)
    {
        v = Math.Clamp(v, -12000, 12000);
        h = Math.Clamp(h, -12000, 12000);
        if (v == 0 && h == 0) return;
        lock (gate) sink.Scroll(v, h);
    }

    public void KeyState(string name, bool down) { lock (gate) sink.Key(name, down); }

    /// <summary>Presses modifiers, taps the key, releases modifiers in reverse.</summary>
    public bool Combo(string key, IReadOnlyList<string> mods)
    {
        lock (gate)
        {
            var held = new List<string>();
            foreach (var m in mods.Distinct())
                if (m is "Ctrl" or "Shift" or "Alt" or "Win" && sink.Key(m, true)) held.Add(m);
            bool ok = sink.Key(key, true);
            if (ok) sink.Key(key, false);
            for (int i = held.Count - 1; i >= 0; i--) sink.Key(held[i], false);
            return ok;
        }
    }

    public void Text(string s)
    {
        if (s.Length > 4000) s = s[..4000];
        lock (gate) sink.Text(s);
    }

    /// <summary>First call holds Alt and taps Tab; more calls within 1.2 s step through windows; then Alt lets go.</summary>
    public void AltTab(bool back)
    {
        lock (gate)
        {
            if (!altHeld) { sink.Key("Alt", true); altHeld = true; }
            if (back) sink.Key("Shift", true);
            sink.Key("Tab", true);
            sink.Key("Tab", false);
            if (back) sink.Key("Shift", false);
            altTimer ??= new System.Threading.Timer(_ => { lock (gate) { if (altHeld) { sink.Key("Alt", false); altHeld = false; } } });
            altTimer.Change(1200, Timeout.Infinite);
        }
    }

    public void ReleaseAll(IEnumerable<char> buttons, IEnumerable<string> keys)
    {
        lock (gate)
        {
            foreach (var b in buttons) sink.Button(b, false);
            foreach (var k in keys) sink.Key(k, false);
        }
    }

    public void Dispose()
    {
        altTimer?.Dispose();
        sink.Dispose();
    }

    public static IInputSink Create()
    {
        if (OperatingSystem.IsWindows()) return new WindowsInput();
        if (OperatingSystem.IsLinux()) return new LinuxInput();
        return new NoInput("Mouse and keyboard control isn't supported on this OS.");
    }
}

public sealed class NoInput : IInputSink
{
    public NoInput(string why) => Problem = why;
    public bool Available => false;
    public string? Problem { get; }
    public void Move(int dx, int dy) { }
    public void Button(char b, bool down) { }
    public void Scroll(int v, int h) { }
    public bool Key(string name, bool down) => false;
    public void Text(string s) { }
    public void Dispose() { }
}

// =====================================================================================
// Windows: SendInput
// =====================================================================================

public sealed class WindowsInput : IInputSink
{
    public bool Available => true;
    public string? Problem => null;

    const uint INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
    const uint MOUSEEVENTF_MOVE = 0x0001, MOUSEEVENTF_LEFTDOWN = 0x0002, MOUSEEVENTF_LEFTUP = 0x0004,
               MOUSEEVENTF_RIGHTDOWN = 0x0008, MOUSEEVENTF_RIGHTUP = 0x0010, MOUSEEVENTF_MIDDLEDOWN = 0x0020,
               MOUSEEVENTF_MIDDLEUP = 0x0040, MOUSEEVENTF_WHEEL = 0x0800, MOUSEEVENTF_HWHEEL = 0x1000;
    const uint KEYEVENTF_EXTENDEDKEY = 0x0001, KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_UNICODE = 0x0004;

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public InputUnion U; }

    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint n, INPUT[] inputs, int size);

    [DllImport("user32.dll")]
    static extern uint MapVirtualKey(uint code, uint mapType);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern short VkKeyScan(char ch);

    static readonly int Size = Marshal.SizeOf<INPUT>();

    static void Send(params INPUT[] inputs)
    {
        if (inputs.Length > 0) SendInput((uint)inputs.Length, inputs, Size);
    }

    static INPUT Mouse(uint flags, int dx = 0, int dy = 0, int data = 0) => new()
    {
        type = INPUT_MOUSE,
        U = new InputUnion { mi = new MOUSEINPUT { dx = dx, dy = dy, mouseData = unchecked((uint)data), dwFlags = flags } },
    };

    static INPUT Kbd(ushort vk, ushort scan, uint flags) => new()
    {
        type = INPUT_KEYBOARD,
        U = new InputUnion { ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = flags } },
    };

    public void Move(int dx, int dy) => Send(Mouse(MOUSEEVENTF_MOVE, dx, dy));

    public void Button(char b, bool down)
    {
        uint f = b switch
        {
            'r' => down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP,
            'm' => down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP,
            _ => down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP,
        };
        Send(Mouse(f));
    }

    public void Scroll(int v, int h)
    {
        var list = new List<INPUT>(2);
        if (v != 0) list.Add(Mouse(MOUSEEVENTF_WHEEL, data: v));
        if (h != 0) list.Add(Mouse(MOUSEEVENTF_HWHEEL, data: h));
        Send(list.ToArray());
    }

    static readonly Dictionary<string, ushort> Named = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Backspace"] = 0x08, ["Tab"] = 0x09, ["Enter"] = 0x0D, ["Shift"] = 0x10, ["Ctrl"] = 0x11, ["Alt"] = 0x12,
        ["Pause"] = 0x13, ["CapsLock"] = 0x14, ["Esc"] = 0x1B, ["Space"] = 0x20, ["PageUp"] = 0x21, ["PageDown"] = 0x22,
        ["End"] = 0x23, ["Home"] = 0x24, ["Left"] = 0x25, ["Up"] = 0x26, ["Right"] = 0x27, ["Down"] = 0x28,
        ["PrintScreen"] = 0x2C, ["Insert"] = 0x2D, ["Delete"] = 0x2E, ["Win"] = 0x5B, ["Menu"] = 0x5D,
        ["F1"] = 0x70, ["F2"] = 0x71, ["F3"] = 0x72, ["F4"] = 0x73, ["F5"] = 0x74, ["F6"] = 0x75,
        ["F7"] = 0x76, ["F8"] = 0x77, ["F9"] = 0x78, ["F10"] = 0x79, ["F11"] = 0x7A, ["F12"] = 0x7B,
        ["BrowserBack"] = 0xA6, ["BrowserForward"] = 0xA7,
        ["Mute"] = 0xAD, ["VolumeDown"] = 0xAE, ["VolumeUp"] = 0xAF,
        ["Next"] = 0xB0, ["Prev"] = 0xB1, ["Stop"] = 0xB2, ["PlayPause"] = 0xB3,
    };

    // Keys that live on the "extended" part of the keyboard; apps can tell them apart.
    static readonly HashSet<ushort> Extended = new()
    {
        0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2C, 0x2D, 0x2E, 0x5B, 0x5D,
        0xA6, 0xA7, 0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3,
    };

    public bool Key(string name, bool down)
    {
        ushort vk;
        if (Named.TryGetValue(name, out var n)) vk = n;
        else if (name.Length == 1)
        {
            char c = name[0];
            if (c is >= 'a' and <= 'z') vk = (ushort)char.ToUpperInvariant(c);
            else if (c is >= 'A' and <= 'Z' or >= '0' and <= '9') vk = c;
            else
            {
                short r = VkKeyScan(c);
                if (r == -1) return false;
                vk = (ushort)(r & 0xFF);
            }
        }
        else return false;

        ushort scan = (ushort)MapVirtualKey(vk, 0);
        uint flags = (down ? 0 : KEYEVENTF_KEYUP) | (Extended.Contains(vk) ? KEYEVENTF_EXTENDEDKEY : 0);
        Send(Kbd(vk, scan, flags));
        return true;
    }

    public void Text(string s)
    {
        var list = new List<INPUT>(s.Length * 2);
        foreach (var ch in s.Replace("\r\n", "\n"))
        {
            if (ch == '\n' || ch == '\r')
            {
                list.Add(Kbd(0x0D, (ushort)MapVirtualKey(0x0D, 0), 0));
                list.Add(Kbd(0x0D, (ushort)MapVirtualKey(0x0D, 0), KEYEVENTF_KEYUP));
            }
            else if (ch == '\t')
            {
                list.Add(Kbd(0x09, (ushort)MapVirtualKey(0x09, 0), 0));
                list.Add(Kbd(0x09, (ushort)MapVirtualKey(0x09, 0), KEYEVENTF_KEYUP));
            }
            else
            {
                // Each UTF-16 unit separately: Windows pairs surrogates itself, so emoji work.
                list.Add(Kbd(0, ch, KEYEVENTF_UNICODE));
                list.Add(Kbd(0, ch, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
            }
        }
        Send(list.ToArray());
    }

    public void Dispose() { }
}

// =====================================================================================
// Linux: a virtual device through /dev/uinput (works on X11 and Wayland alike)
// =====================================================================================

public sealed class LinuxInput : IInputSink
{
    const int O_WRONLY = 1, O_NONBLOCK = 0x800;
    const nuint UI_SET_EVBIT = 0x40045564, UI_SET_KEYBIT = 0x40045565, UI_SET_RELBIT = 0x40045566;
    const nuint UI_DEV_CREATE = 0x5501, UI_DEV_DESTROY = 0x5502;
    const ushort EV_SYN = 0, EV_KEY = 1, EV_REL = 2;
    const ushort REL_X = 0, REL_Y = 1, REL_HWHEEL = 6, REL_WHEEL = 8;
    const ushort BTN_LEFT = 0x110, BTN_RIGHT = 0x111, BTN_MIDDLE = 0x112;

    [DllImport("libc", SetLastError = true)] static extern int open(string path, int flags);
    [DllImport("libc", SetLastError = true)] static extern int ioctl(int fd, nuint request, nint arg);
    [DllImport("libc", SetLastError = true)] static extern nint write(int fd, byte[] buf, nint count);
    [DllImport("libc")] static extern int close(int fd);

    readonly int fd = -1;
    int wheelV, wheelH;
    public bool Available => fd >= 0;
    public string? Problem { get; }

    public LinuxInput()
    {
        fd = open("/dev/uinput", O_WRONLY | O_NONBLOCK);
        if (fd < 0)
        {
            Problem = "Can't open /dev/uinput. Run linux-setup.sh once (adds a udev rule and the 'input' group), then log out and back in.";
            Log.Write(Problem + " errno=" + Marshal.GetLastWin32Error());
            return;
        }
        ioctl(fd, UI_SET_EVBIT, EV_KEY);
        ioctl(fd, UI_SET_EVBIT, EV_REL);
        ioctl(fd, UI_SET_EVBIT, EV_SYN);
        for (int k = 1; k < 256; k++) ioctl(fd, UI_SET_KEYBIT, k);
        ioctl(fd, UI_SET_KEYBIT, BTN_LEFT);
        ioctl(fd, UI_SET_KEYBIT, BTN_RIGHT);
        ioctl(fd, UI_SET_KEYBIT, BTN_MIDDLE);
        ioctl(fd, UI_SET_RELBIT, REL_X);
        ioctl(fd, UI_SET_RELBIT, REL_Y);
        ioctl(fd, UI_SET_RELBIT, REL_WHEEL);
        ioctl(fd, UI_SET_RELBIT, REL_HWHEEL);

        // struct uinput_user_dev: name[80], input_id{bustype,vendor,product,version}, ff_effects_max, abs arrays (4 x 64 x s32)
        var dev = new byte[80 + 8 + 4 + 4 * 64 * 4];
        var name = System.Text.Encoding.ASCII.GetBytes("Grim's Tether virtual input");
        Array.Copy(name, dev, Math.Min(name.Length, 79));
        BitConverter.GetBytes((ushort)0x06).CopyTo(dev, 80);   // BUS_VIRTUAL
        BitConverter.GetBytes((ushort)0x1209).CopyTo(dev, 82); // vendor
        BitConverter.GetBytes((ushort)0x7e7e).CopyTo(dev, 84); // product
        BitConverter.GetBytes((ushort)1).CopyTo(dev, 86);      // version
        if (write(fd, dev, dev.Length) != dev.Length || ioctl(fd, UI_DEV_CREATE, 0) < 0)
        {
            Problem = "Couldn't create the virtual input device (uinput).";
            Log.Write(Problem + " errno=" + Marshal.GetLastWin32Error());
            close(fd);
            fd = -1;
        }
    }

    void Emit(ushort type, ushort code, int value)
    {
        if (fd < 0) return;
        var ev = new byte[24]; // struct input_event on 64-bit: timeval(16) type(2) code(2) value(4)
        BitConverter.GetBytes(type).CopyTo(ev, 16);
        BitConverter.GetBytes(code).CopyTo(ev, 18);
        BitConverter.GetBytes(value).CopyTo(ev, 20);
        write(fd, ev, ev.Length);
    }

    void Syn() => Emit(EV_SYN, 0, 0);

    public void Move(int dx, int dy)
    {
        if (dx != 0) Emit(EV_REL, REL_X, dx);
        if (dy != 0) Emit(EV_REL, REL_Y, dy);
        Syn();
    }

    public void Button(char b, bool down)
    {
        Emit(EV_KEY, b switch { 'r' => BTN_RIGHT, 'm' => BTN_MIDDLE, _ => BTN_LEFT }, down ? 1 : 0);
        Syn();
    }

    public void Scroll(int v, int h)
    {
        // uinput wheels are whole notches; keep the remainder for smooth two-finger scrolling.
        wheelV += v;
        wheelH += h;
        int nv = wheelV / 120, nh = wheelH / 120;
        wheelV -= nv * 120;
        wheelH -= nh * 120;
        if (nv != 0) Emit(EV_REL, REL_WHEEL, nv);
        if (nh != 0) Emit(EV_REL, REL_HWHEEL, nh);
        if (nv != 0 || nh != 0) Syn();
    }

    static readonly Dictionary<string, ushort> Named = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Esc"] = 1, ["Backspace"] = 14, ["Tab"] = 15, ["Enter"] = 28, ["Ctrl"] = 29, ["Shift"] = 42, ["Alt"] = 56,
        ["Space"] = 57, ["CapsLock"] = 58, ["F1"] = 59, ["F2"] = 60, ["F3"] = 61, ["F4"] = 62, ["F5"] = 63, ["F6"] = 64,
        ["F7"] = 65, ["F8"] = 66, ["F9"] = 67, ["F10"] = 68, ["F11"] = 87, ["F12"] = 88, ["PrintScreen"] = 99,
        ["Home"] = 102, ["Up"] = 103, ["PageUp"] = 104, ["Left"] = 105, ["Right"] = 106, ["End"] = 107,
        ["Down"] = 108, ["PageDown"] = 109, ["Insert"] = 110, ["Delete"] = 111, ["Mute"] = 113,
        ["VolumeDown"] = 114, ["VolumeUp"] = 115, ["Pause"] = 119, ["Win"] = 125, ["Menu"] = 127,
        ["BrowserBack"] = 158, ["BrowserForward"] = 159, ["Next"] = 163, ["PlayPause"] = 164, ["Prev"] = 165, ["Stop"] = 166,
    };

    // US layout: character -> (keycode, needs shift)
    static readonly Dictionary<char, (ushort Code, bool Shift)> Chars = BuildChars();

    static Dictionary<char, (ushort, bool)> BuildChars()
    {
        var d = new Dictionary<char, (ushort, bool)>();
        void Row(string plain, string shifted, ushort start)
        {
            for (int i = 0; i < plain.Length; i++) d[plain[i]] = ((ushort)(start + i), false);
            for (int i = 0; i < shifted.Length; i++) if (shifted[i] != ' ') d[shifted[i]] = ((ushort)(start + i), true);
        }
        Row("1234567890-=", "!@#$%^&*()_+", 2);
        Row("qwertyuiop[]", "QWERTYUIOP{}", 16);
        Row("asdfghjkl;'`", "ASDFGHJKL:\"~", 30);
        d['\\'] = (43, false); d['|'] = (43, true);
        Row("zxcvbnm,./", "ZXCVBNM<>?", 44);
        d[' '] = (57, false);
        d['\n'] = (28, false);
        d['\t'] = (15, false);
        return d;
    }

    public bool Key(string name, bool down)
    {
        ushort code;
        if (Named.TryGetValue(name, out var n)) code = n;
        else if (name.Length == 1 && Chars.TryGetValue(char.ToLowerInvariant(name[0]), out var c)) code = c.Code;
        else if (name.Length == 1 && Chars.TryGetValue(name[0], out var c2)) code = c2.Code;
        else return false;
        Emit(EV_KEY, code, down ? 1 : 0);
        Syn();
        return true;
    }

    public void Text(string s)
    {
        s = s.Replace("\r\n", "\n");
        // Phone keyboards love typographic punctuation: type the plain version.
        s = s.Replace('\u2019', '\'').Replace('\u2018', '\'').Replace('\u201C', '"').Replace('\u201D', '"')
             .Replace('\u2013', '-').Replace('\u2014', '-').Replace('\u00A0', ' ').Replace("\u2026", "...");
        for (int i = 0; i < s.Length;)
        {
            bool plain = Chars.ContainsKey(s[i]);
            int end = i + 1;
            while (end < s.Length && Chars.ContainsKey(s[end]) == plain) end++;
            if (plain) TypeKeys(s[i..end]); else Paste(s[i..end]);
            i = end;
        }
    }

    /// <summary>é, ж, 日… have no key here, so they go through the clipboard (which this replaces).</summary>
    void Paste(string s)
    {
        try
        {
            Platform.SetClipboard(s);
            Thread.Sleep(40);
            Key("Ctrl", true); Key("v", true); Key("v", false); Key("Ctrl", false);
            Thread.Sleep(90); // apps fetch the clipboard a moment later: don't replace it under them
        }
        catch (Exception ex) { Log.Write("typing by paste: " + ex.Message); } // no working clipboard: skip these
    }

    void TypeKeys(string s)
    {
        foreach (var ch in s)
        {
            if (!Chars.TryGetValue(ch, out var k)) continue;
            if (k.Shift) { Emit(EV_KEY, 42, 1); Syn(); }
            Emit(EV_KEY, k.Code, 1); Syn();
            Emit(EV_KEY, k.Code, 0); Syn();
            if (k.Shift) { Emit(EV_KEY, 42, 0); Syn(); }
        }
    }

    public void Dispose()
    {
        if (fd >= 0)
        {
            ioctl(fd, UI_DEV_DESTROY, 0);
            close(fd);
        }
    }
}
