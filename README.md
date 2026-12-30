# Grim's Tether

One small app that replaces LocalSend + Remote Mouse + "cast to TV", made for **your devices only**.

- **Mouse & keyboard**: your phone becomes a trackpad (opens straight to it), with a keyboard, media remote and clipboard in the top bar.
- **Files**: browse your SHARED folder from any device, view photos/videos, open them in the phone's own apps, download, upload whole folders. Files are always sent byte-for-byte, so EXIF, dates and Google Photos metadata survive.
- **Cast**: play the *original* file on the PC, on any device running Tether as a "screen" (projector, TV browser, spare tablet), or on a DLNA TV/projector. The player pulls the full file from the PC, so no more sideways, phone-sized re-streams.

## Start it (Windows)

Double-click **`Start Grim's Tether.bat`**. The first time it builds itself (about a minute), then it lives in the tray. It also adds itself to the Start menu, so afterwards you can press the Windows key and search **Grim** or **Tether**.

Tray icon: left-click opens it, right-click for *Pair a phone…*, *Open shared folder*, *Start with Windows*, *Quit*.

## Pair your phone

1. On the PC: tray icon → **Pair a phone…** (a browser page opens with a QR code and a 6-digit code).
2. If the page shows **Windows Firewall → Allow**, press it once and accept the Windows prompt.
3. On the phone (Tailscale on, or on the same Wi-Fi): scan the QR code, or open one of the listed addresses and type the code.
4. Chrome menu → **Add to Home screen** / **Install app**. From then on it opens like an app, straight to the trackpad.

For a fully installable app, use the **Turn on HTTPS through Tailscale** button on the PC page. It gives Tether an `https://<pc>.<tailnet>.ts.net` address only your tailnet can reach.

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

- Answers only to loopback, your LAN and Tailscale addresses. Everything else gets a 403.
- New devices must type the 6-digit code shown on the PC. Codes rotate every 5 minutes, and 5 wrong guesses lock pairing for 30 s and change the code.
- Each device has its own revocable key (PC page → Paired devices → Revoke). The PC stores only hashes.
- Every request that changes something needs a custom header other websites can't send (CSRF guard). The live socket checks its origin.
- File access is locked inside the shared folders: no `..`, no drive letters, no following links/junctions out.
- Links handed to TVs and "Open with" apps are HMAC-signed, expire, and open exactly one file.
- Deleting only moves files to the Recycle Bin / Trash.
- No cloud, accounts, analytics or update checks.

Settings live in `%APPDATA%\Grim's Tether\config.json`. The log is `tether.log` next to it.

## CachyOS / Linux

`build.ps1` also produces `dist\linux\` (self-contained, nothing to install). Copy that folder to the CachyOS machine, then inside it:

```bash
chmod +x linux-setup.sh && ./linux-setup.sh   # once: uinput access, helpers, autostart + menu entry
./GrimsTether
```

Log out and back in once after the setup so the `input` group applies. Mouse/keyboard use `/dev/uinput`, so it works on both Wayland and X11. Typing through uinput is US-layout ASCII; for anything else use *Remote → Clipboard → Send & paste*.

## Build

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1            # both
powershell -ExecutionPolicy Bypass -File build.ps1 -Windows   # just Windows
```

Needs the .NET 9 SDK. Thumbnails use ffmpeg if it's on PATH.

## Not done yet

- **Automatic mirroring** of chosen folders (PC ↔ CachyOS, or onto the phone's storage). On the phone this needs a native Android app, because a browser app can't write into phone folders by itself. Today you get on-demand browsing plus zip/folder download and folder upload, all keeping structure and dates.
- **Share to Tether** from Android's share menu (needs the HTTPS install).
