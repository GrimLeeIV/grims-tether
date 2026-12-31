# Grim's Tether

**Your phone as a mouse, keyboard, remote and file browser for your PC. One app, no account, no cloud, no ads.**

![Trackpad, files, media remote and casting screens on a phone](docs/screenshots.png)

**[Download the latest version](https://github.com/GrimLeeIV/grims-tether/releases/latest)** (free, nothing else to install)

I was juggling Tailscale, LocalSend and Remote Mouse just to use my own PC from the couch, and casting from my phone kept coming out sideways and blurry. So this is all of that in one app. The PC runs a small tray program, and your phone just opens a page in its browser. Nothing to install from an app store.

## What it's good for

- **PC plugged into the TV?** Your phone is the trackpad, keyboard and media remote. It opens straight to the mouse.
- **Moving photos and videos around.** Browse, view, download and upload whole folders. Files are copied byte for byte, so dates, EXIF and folder structure survive.
- **Casting without the mush.** Your TV or projector plays the original file straight from the PC, at its real resolution and the right way up, instead of a re-stream of your phone's screen.
- **Quick hops between devices.** Send a link or some text to the PC's clipboard, or a file to another paired device.
- **Reaching your PC when you're out**, through Tailscale, without opening anything to the internet.
- **Shooting Gaussian splats or mocap.** Use a phone as a camera with locked focus and exposure, triggered from another device, saving straight to the PC.

Speaks English, 简体中文, Español, Português (Brasil), Français, Deutsch, Italiano, Polski, Русский, Türkçe, Bahasa Indonesia, 日本語 and 한국어. It follows each device's own language, and you can change it under **Settings**. The translations were made with AI, so if something reads oddly in your language, please open an issue.

**Probably not for you if** you want to see your PC's screen on your phone (it's not remote desktop), automatic folder sync, or guest access with limited permissions.

Windows with an Android phone is the setup I use every day. The Linux build and DLNA casting are newer and much less tested, so bug reports are welcome.

Built with AI (Claude), and free under the MIT licence: take it, change it, ship it.

## Read this first

**A paired device has full control of your PC.** It can move the mouse, type, read the clipboard, change files in the shared folders and open them. Treat pairing like handing someone your unlocked computer.

- Pair only devices you own. If one is lost or sold, revoke it on the PC page.
- **Use the Tailscale address when you can.** It's encrypted. Plain `http://192.168…` addresses are not: someone on the same Wi-Fi could read what you type or copy a device's sign-in. Only use them on a home network you trust.
- **Never put Tether on the public internet.** No port forwarding, no Tailscale Funnel, no public tunnels.
- This is a hobby project. Nobody has professionally audited it, and it comes with no warranty.

## What you need

- **PC:** 64-bit Windows 10/11 or 64-bit Linux, on a normal (x64) or ARM processor. Linux and ARM build fine but haven't been tried on real machines yet. No macOS version.
- **Phone, tablet, TV or another computer:** anything with a reasonably recent browser. Android is the tested one. iPhone and iPad should work, minus what their browsers don't offer (no uploading whole folders, fewer camera controls).
- [Tailscale](https://tailscale.com) on the PC and your devices (recommended, free for personal use)
- [ffmpeg](https://ffmpeg.org) on PATH for photo and video previews (optional)

## Start it (Windows)

1. [Download](https://github.com/GrimLeeIV/grims-tether/releases/latest) `GrimsTether-…-windows-x64.zip` and unzip it somewhere it can stay.
2. Double-click **`GrimsTether.exe`**. It lives in the tray (by the clock) from then on.

Windows may say **"Windows protected your PC"**, because the app isn't signed (certificates cost money). If you got it from the link above, choose **More info → Run anyway**. If you'd rather not, [build it yourself](#build).

It also adds itself to the Start menu, so afterwards you can press the Windows key and search **Grim** or **Tether**.

Tray icon: left-click opens it, right-click for *Pair a phone…*, *Open shared folder*, *Start with Windows*, *Quit*.

## Pair your phone

1. On the PC: tray icon → **Pair a phone…** (a browser page opens with a QR code and a 6-digit code).
2. If the page shows **Windows Firewall → Allow**, press it once and accept the Windows prompt. Over home Wi-Fi this only works if Windows has that network set to **Private** (Windows Settings → Network & Internet → your network). Tailscale works either way.
3. On the phone (Tailscale on, or on the same Wi-Fi): scan the QR code, or open one of the listed addresses and type the code.
4. Chrome menu → **Add to Home screen** / **Install app**. From then on it opens like an app, straight to the trackpad.

The shared folder starts as `SHARED` in your user folder. Change it or add more under **Shared folders** on the PC page.

For a fully installable app, use the **Turn on HTTPS through Tailscale** button on the PC page. It gives Tether an `https://<pc>.<tailnet>.ts.net` address only your tailnet can reach.

### Looking at photos and videos

Double-tap (or double-click) to zoom in on that spot, and again to zoom back out. Drag to move around, pinch or use the mouse wheel to zoom further. At normal size, swiping still goes to the next one. While a video is zoomed in, a single tap plays or pauses it.

### Trackpad

| Gesture | Does |
|---|---|
| Move one finger | Move the cursor |
| Tap | Left click (double-tap = double-click) |
| Hold, then move | Grab & drag |
| Two fingers | Scroll (with momentum) |
| Two-finger tap | Right click |
| Three-finger tap | Middle click |
| L / R buttons | Real press-and-hold buttons |
| Middle strip | Scroll wheel (or switch on **Settings → Scroll bar on the right**) |

## Capture (splats & mocap)

Turns a phone into a camera for Gaussian-splat photo sets and mocap video. Everything lands in `SHARED\Captures\<date_time_mode>\` on the PC.

1. The camera only works on a secure address: on the PC page use **Turn on HTTPS through Tailscale** (the first time, Tailscale asks you to allow HTTPS for your tailnet in its admin site), then pair the camera phone on the `https://…ts.net` address. The camera phone needs the Tailscale app, signed in to the same account.
2. On the camera phone: **Capture → Splat camera** or **Mocap camera**. Tap the padlock to lock focus, exposure and white balance once the picture looks right.
3. **Splat**: shutter button or the 1 s timer while you walk around the object → `splat_0001.jpg…` (full-size photos when the browser allows, otherwise video frames).
4. **Mocap**: record / stop → `take_01.mp4` (or `.webm`).
5. Any other paired device gets remote buttons under **Capture → Cameras**. A Bluetooth gamepad works too: A shoot/record, B timer, X lock, Y new session, LB/RB splat/mocap, Start record, D-pad up dims the camera screen. Selfie-stick shutters only work if the browser receives their key (test it on the Capture tab).
6. **Viewfinder**: tap the eye on a camera's card to see a small live picture from it (about 5 frames a second, 400 px), handy for checking you're in frame. The camera only sends it while someone is watching, and stops a few seconds after they close the tab.

Settings (gear) has the lens, resolution/fps, timer interval, manual shutter/ISO/focus/white-balance sliders when the phone exposes them, and a list of what the camera allows. Files queue on the phone and retry until the PC has them.

## Projector / TV

The cleanest route: open Tether in the projector's browser, pair it, then in **Settings** turn on **Start as a screen**. Anything you cast from Files on any device shows up there full-screen, at the file's real resolution and orientation.

If the projector has a DLNA / "media receiver" option instead, turn it on, go to **Cast → Scan**, and pick it.

## Security

- Answers only to loopback, your local network and Tailscale. Everything else gets a 403, including requests passed on from outside through Tailscale Funnel.
- The Windows firewall rule covers Tailscale and networks set to Private, never public Wi-Fi.
- New devices must type the 6-digit code shown on the PC. A code only exists once the PC page has shown one, works once and lasts 5 minutes. Every 5 wrong guesses replace the code and pause pairing: 30 seconds at first, doubling up to 15 minutes.
- The PC shows a notification whenever a new device pairs.
- Each device has its own revocable key (PC page → Paired devices → Revoke). The PC stores only hashes.
- Every request that changes something needs a custom header other websites can't send (CSRF guard). The live socket checks its origin.
- File access is locked inside the shared folders: no `..`, no drive letters, no following links/junctions out.
- Web pages and SVGs opened from the shared folders are sandboxed: they can't run scripts or act as you.
- Links handed to TVs and "Open with" apps are HMAC-signed, expire, and open exactly one file.
- Deleting only moves files to the Recycle Bin / Trash.
- No cloud, accounts, analytics or update checks.

Known limits: plain home-network addresses are not encrypted (see [Read this first](#read-this-first)), and there are no restricted devices, so every paired device can do everything described above.

Settings live in `%APPDATA%\Grim's Tether\config.json`. The log is `tether.log` next to it.

## Linux (CachyOS, Arch, Ubuntu, Debian, Fedora, openSUSE…)

[Download](https://github.com/GrimLeeIV/grims-tether/releases/latest) `GrimsTether-…-linux-x64.tar.gz` (nothing else to install; `arm64` is for a Raspberry Pi 4/5 with a 64-bit system) and unpack it. **It hasn't been tested on a real Linux machine yet**, so please report what happens. Inside the folder:

```bash
chmod +x linux-setup.sh && ./linux-setup.sh   # once: uinput access, helpers, autostart + menu entry
./GrimsTether
```

Log out and back in once after the setup so the `input` group applies. Mouse/keyboard use `/dev/uinput`, so it works on both Wayland and X11. Keys are typed as on a US keyboard layout. Text with other characters (é, ß, 日本…) is pasted through the clipboard instead, which replaces whatever you had copied. Most terminals don't paste on Ctrl+V, so those characters won't arrive there.

## Build

On Windows with the [.NET 9 SDK](https://dotnet.microsoft.com/download), double-click `Start Grim's Tether.bat`: it builds the app the first time, then starts it. Or by hand:

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1            # both
powershell -ExecutionPolicy Bypass -File build.ps1 -Windows   # just Windows
powershell -ExecutionPolicy Bypass -File build.ps1 -Release   # the downloads, in dist\release
```

Thumbnails use ffmpeg if it's on PATH.

Translations are in `web/lang/`, one file per language, with the English text as the key. Anything missing shows in English. `node tools/check-lang.mjs` checks them.

## Not done yet

- **Automatic mirroring** of chosen folders (PC ↔ CachyOS, or onto the phone's storage). On the phone this needs a native Android app, because a browser app can't write into phone folders by itself. Today you get on-demand browsing plus zip/folder download and folder upload, all keeping structure and dates.
- **Share to Tether** from Android's share menu (needs the HTTPS install).

## Licence

[MIT](LICENSE). Use it, change it, share it, at your own risk. It uses [QRCoder](https://github.com/codebude/QRCoder) (MIT) for the QR code.
