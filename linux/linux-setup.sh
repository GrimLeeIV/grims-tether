#!/usr/bin/env bash
# One-time setup for Grim's Tether on Linux (CachyOS / Arch and others).
#  1. Lets your user create a virtual mouse/keyboard (/dev/uinput) without root.
#  2. Installs the clipboard, trash and preview helpers (pacman, apt, dnf or zypper).
#  3. Adds a start-at-login entry and an app-menu entry.
# Run from the folder that holds GrimsTether:  ./linux-setup.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
chmod +x "$here/GrimsTether"

echo "== uinput access (needs sudo once)"
echo 'KERNEL=="uinput", GROUP="input", MODE="0660", OPTIONS+="static_node=uinput"' | sudo tee /etc/udev/rules.d/60-grims-tether-uinput.rules >/dev/null
echo uinput | sudo tee /etc/modules-load.d/grims-tether-uinput.conf >/dev/null
sudo modprobe uinput || true
getent group input >/dev/null || sudo groupadd -r input
sudo usermod -aG input "$USER"
sudo udevadm control --reload-rules && sudo udevadm trigger /dev/uinput || true

echo "== helpers (clipboard, trash, thumbnails)"
if command -v pacman >/dev/null; then
  sudo pacman -S --needed --noconfirm wl-clipboard xclip glib2 libnotify ffmpeg || true
elif command -v apt-get >/dev/null; then     # Debian, Ubuntu, Mint, Raspberry Pi OS
  sudo apt-get update || true
  sudo apt-get install -y wl-clipboard xclip libglib2.0-bin libnotify-bin ffmpeg || true
elif command -v dnf >/dev/null; then         # Fedora (its own ffmpeg build is called ffmpeg-free)
  sudo dnf install -y wl-clipboard xclip glib2 libnotify || true
  command -v ffmpeg >/dev/null || sudo dnf install -y ffmpeg-free || true
elif command -v zypper >/dev/null; then      # openSUSE
  sudo zypper --non-interactive install wl-clipboard xclip glib2-tools libnotify-tools ffmpeg || true
else
  echo "Install these yourself if you can: wl-clipboard or xclip, gio (glib2), ffmpeg"
fi

echo "== start at login + app menu"
mkdir -p "$HOME/.config/autostart" "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/grims-tether.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Grim's Tether
Comment=Mouse, keyboard, files and casting from your own devices
Exec="$here/GrimsTether"
Icon=$here/web/icon-512.png
Terminal=false
Categories=Utility;Network;
EOF
sed 's|Exec="\(.*\)"|Exec="\1" --tray|' "$HOME/.local/share/applications/grims-tether.desktop" > "$HOME/.config/autostart/grims-tether.desktop"

echo
echo "Done. Log out and back in once (for the 'input' group), then start Grim's Tether from the app menu."
echo "If you use a firewall (ufw/firewalld), allow TCP 47800 on your LAN / tailscale0."
