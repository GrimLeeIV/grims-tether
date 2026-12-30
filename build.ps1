# Builds Grim's Tether.
#   dist\windows\GrimsTether.exe   tray app (needs the .NET 9 Desktop + ASP.NET Core runtimes, already on this PC)
#   dist\linux\GrimsTether          self-contained, for CachyOS / any x64 Linux (no runtime to install)
# Usage:  powershell -ExecutionPolicy Bypass -File build.ps1 [-Windows] [-Linux]
param([switch]$Windows, [switch]$Linux)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not $Windows -and -not $Linux) { $Windows = $true; $Linux = $true }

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
Write-Host "Done. Output in dist\" -ForegroundColor Green
