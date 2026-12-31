# Builds Grim's Tether.
#   dist\windows\GrimsTether.exe   tray app (needs the .NET 9 Desktop + ASP.NET Core runtimes, already on this PC)
#   dist\linux\GrimsTether          self-contained, for CachyOS / any x64 Linux (no runtime to install)
# -Release also makes ARM64 versions (Snapdragon laptops, Raspberry Pi 4/5 with a 64-bit OS).
# Usage:  powershell -ExecutionPolicy Bypass -File build.ps1 [-Windows] [-Linux]
#         ... build.ps1 -Release   makes the downloads in dist\release (Windows one includes .NET, nothing to install)
param([switch]$Windows, [switch]$Linux, [switch]$Release)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not $Windows -and -not $Linux -and -not $Release) { $Windows = $true; $Linux = $true }

if (-not (Test-Path 'app.ico')) { & powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1 }

# MSBuild's publish step breaks on an apostrophe in the output path ("Grim's Tether"),
# so publish into a temp folder first and copy the result into dist\.
$stage = Join-Path $env:TEMP 'GrimsTetherBuild'

function Publish($tfm, $rid, $name, [string[]]$extra) {
    $out = Join-Path $stage $name
    if (Test-Path $out) { Remove-Item $out -Recurse -Force }
    Write-Host "Building $name..." -ForegroundColor Cyan
    & dotnet publish GrimsTether.csproj -c Release -f $tfm -r $rid -p:PublishSingleFile=true -p:DebugType=none -o $out @extra
    if ($LASTEXITCODE -ne 0) { throw "$name build failed" }
    $dest = Join-Path $PSScriptRoot "dist\$name"
    if (Test-Path $dest) {
        # Keep going if the app is running: only replace what changed.
        Get-ChildItem $dest -Recurse -File | Where-Object { -not (Test-Path (Join-Path $out ($_.FullName.Substring($dest.Length + 1)))) } | Remove-Item -Force -ErrorAction SilentlyContinue
    }
    New-Item -ItemType Directory -Force $dest | Out-Null
    # A running exe can't be overwritten but can be renamed: the open copy carries on until it's restarted.
    $exe = Join-Path $dest 'GrimsTether.exe'
    if (Test-Path $exe) {
        Get-ChildItem $dest -Filter 'GrimsTether.old*' | Remove-Item -Force -ErrorAction SilentlyContinue
        try { [IO.File]::Open($exe, 'Open', 'ReadWrite', 'None').Dispose() }
        catch { Rename-Item $exe "GrimsTether.old$(Get-Date -Format yyyyMMddHHmmss)"; Write-Host 'Grim''s Tether is running: quit it from the tray and start it again to get this version.' -ForegroundColor Yellow }
    }
    Copy-Item (Join-Path $out '*') $dest -Recurse -Force
}

if ($Windows) { Publish 'net9.0-windows' 'win-x64' 'windows' @('--self-contained', 'false') }
if ($Linux) {
    Publish 'net9.0' 'linux-x64' 'linux' @('--self-contained', 'true', '-p:IncludeNativeLibrariesForSelfExtract=true')
    Copy-Item linux\* dist\linux\ -Force
}
if ($Release) {
    $version = ([xml](Get-Content GrimsTether.csproj)).SelectSingleNode('//Version').InnerText
    $selfContained = @('--self-contained', 'true', '-p:IncludeNativeLibrariesForSelfExtract=true', '-p:EnableCompressionInSingleFile=true')
    foreach ($cpu in 'x64', 'arm64') {
        Publish 'net9.0-windows' "win-$cpu" "release\$cpu\GrimsTether-windows" $selfContained
        Publish 'net9.0' "linux-$cpu" "release\$cpu\GrimsTether-linux" $selfContained
        Copy-Item linux\* "dist\release\$cpu\GrimsTether-linux" -Force
        foreach ($os in 'windows', 'linux') { Copy-Item LICENSE, THIRD-PARTY-NOTICES.txt "dist\release\$cpu\GrimsTether-$os" -Force }
    }
    Push-Location dist\release
    Remove-Item *.zip, *.tar.gz, SHA256SUMS.txt -ErrorAction SilentlyContinue
    foreach ($cpu in 'x64', 'arm64') {
        & "$env:SystemRoot\System32\tar.exe" -a -cf "GrimsTether-$version-windows-$cpu.zip" -C $cpu GrimsTether-windows
        if ($LASTEXITCODE -ne 0) { throw 'zip failed' }
        & "$env:SystemRoot\System32\tar.exe" -czf "GrimsTether-$version-linux-$cpu.tar.gz" -C $cpu GrimsTether-linux
        if ($LASTEXITCODE -ne 0) { throw 'tar failed' }
    }
    Get-FileHash *.zip, *.tar.gz | ForEach-Object { "$($_.Hash.ToLower())  $(Split-Path $_.Path -Leaf)" } | Out-File SHA256SUMS.txt -Encoding ascii
    Pop-Location
}
Write-Host "Done. Output in dist\" -ForegroundColor Green
