# Draws the Grim's Tether icon (a cursor on a tether, GIG violet) at every size
# the app needs: app.ico for Windows and PNGs for the phone's home screen.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent

function New-Icon([int]$size, [bool]$maskable) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.InterpolationMode = 'HighQualityBicubic'
    $g.Clear([System.Drawing.Color]::Transparent)
    $s = $size / 64.0

    # Background: rounded square (full bleed when maskable).
    $pad = if ($maskable) { 0 } else { 2 * $s }
    $r = if ($maskable) { 0 } else { 14 * $s }
    $rect = New-Object System.Drawing.RectangleF $pad, $pad, ($size - 2 * $pad), ($size - 2 * $pad)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    if ($r -gt 0) {
        $d = 2 * $r
        $path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
        $path.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
        $path.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
        $path.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
        $path.CloseFigure()
    } else { $path.AddRectangle($rect) }
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(255, 25, 28, 39)), ([System.Drawing.Color]::FromArgb(255, 10, 11, 16)), 45.0
    $g.FillPath($bg, $path)

    # Content scale: maskable icons keep art inside the central 80 % safe zone.
    $k = if ($maskable) { 0.72 } else { 1.0 }
    $g.TranslateTransform($size / 2, $size / 2)
    $g.ScaleTransform($k * $s, $k * $s)
    $g.TranslateTransform(-32, -32)

    $violet = [System.Drawing.Color]::FromArgb(255, 139, 92, 246)
    $light = [System.Drawing.Color]::FromArgb(255, 196, 181, 253)

    # The tether: a curved cable from the bottom-left to the cursor tip.
    $pen = New-Object System.Drawing.Pen $violet, 4.2
    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
    $g.DrawBezier($pen, 12, 52, 12, 36, 30, 44, 27, 25)
    $dot = New-Object System.Drawing.SolidBrush $violet
    $g.FillEllipse($dot, 7.5, 47.5, 9, 9)

    # The cursor arrow.
    $arrow = New-Object System.Drawing.Drawing2D.GraphicsPath
    $pts = @(
        (New-Object System.Drawing.PointF 26, 10),
        (New-Object System.Drawing.PointF 26, 42),
        (New-Object System.Drawing.PointF 33.5, 35),
        (New-Object System.Drawing.PointF 38.5, 46.5),
        (New-Object System.Drawing.PointF 44, 44),
        (New-Object System.Drawing.PointF 39, 33),
        (New-Object System.Drawing.PointF 49.5, 32.5)
    )
    $arrow.AddPolygon($pts)
    $grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.RectangleF 26, 10, 24, 37), $light, $violet, 60.0
    $g.FillPath($grad, $arrow)
    $edge = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 10, 11, 16)), 2.2
    $edge.LineJoin = 'Round'
    $g.DrawPath($edge, $arrow)

    $g.Dispose()
    return $bmp
}

function Save-Png($bmp, $file) {
    $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
}

$web = Join-Path $root 'web'
New-Item -ItemType Directory -Force $web | Out-Null
Save-Png (New-Icon 192 $false) (Join-Path $web 'icon-192.png')
Save-Png (New-Icon 512 $false) (Join-Path $web 'icon-512.png')
Save-Png (New-Icon 512 $true) (Join-Path $web 'icon-maskable.png')
Save-Png (New-Icon 180 $true) (Join-Path $web 'apple-touch-icon.png')

# app.ico with PNG-compressed entries (Windows Vista and later read these).
$sizes = 16, 24, 32, 48, 64, 128, 256
$blobs = foreach ($sz in $sizes) {
    $ms = New-Object System.IO.MemoryStream
    (New-Icon $sz $false).Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    , $ms.ToArray()
}
$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $out
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $sz = $sizes[$i]; $len = $blobs[$i].Length
    $w.Write([byte]($sz % 256)); $w.Write([byte]($sz % 256)); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$len); $w.Write([uint32]$offset)
    $offset += $len
}
foreach ($b in $blobs) { $w.Write($b) }
$w.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $root 'app.ico'), $out.ToArray())
"icons written"
