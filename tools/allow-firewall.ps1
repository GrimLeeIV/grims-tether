# Lets your own devices reach Grim's Tether through Windows Defender Firewall.
# Only from your home network (LocalSubnet) and Tailscale (100.64.0.0/10, fd7a:115c:a1e0::/48).
# Runs elevated (the app asks Windows for permission when you press the button).
param([Parameter(Mandatory = $true)][string]$Program, [int]$Port = 47800)
$ErrorActionPreference = 'Stop'
$remote = @('LocalSubnet', '100.64.0.0/10', 'fd7a:115c:a1e0::/48')
Get-NetFirewallRule -DisplayName "Grim's Tether*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "Grim's Tether (app)" -Direction Inbound -Action Allow -Program $Program `
    -Protocol TCP -LocalPort $Port -RemoteAddress $remote -Profile Any | Out-Null
# DLNA discovery: TVs/projectors answer the search with UDP from the local network.
New-NetFirewallRule -DisplayName "Grim's Tether (TV discovery)" -Direction Inbound -Action Allow -Program $Program `
    -Protocol UDP -RemoteAddress LocalSubnet -Profile Any | Out-Null
Write-Host "Firewall rules added for $Program on port $Port."
Start-Sleep -Seconds 2
