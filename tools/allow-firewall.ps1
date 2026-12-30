# Lets your own devices reach Grim's Tether through Windows Defender Firewall.
#  - Home network: only the local subnet, and only on networks Windows has set to Private (never public Wi-Fi).
#  - Tailscale: only through the Tailscale adapter.
# Runs elevated (the app asks Windows for permission when you press the button).
param([Parameter(Mandatory = $true)][string]$Program, [int]$Port = 47800)
$ErrorActionPreference = 'Stop'
Get-NetFirewallRule -DisplayName "Grim's Tether*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
# Windows' own "allow this app?" prompt can leave rules behind that are wider (or that block); these replace them.
Get-NetFirewallApplicationFilter -Program $Program -ErrorAction SilentlyContinue | Get-NetFirewallRule |
    Where-Object { $_.Direction -eq 'Inbound' } | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "Grim's Tether (home network)" -Direction Inbound -Action Allow -Program $Program `
    -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet -Profile Private, Domain | Out-Null
$tailscale = Get-NetAdapter -Name 'Tailscale' -ErrorAction SilentlyContinue
if ($tailscale) {
    New-NetFirewallRule -DisplayName "Grim's Tether (Tailscale)" -Direction Inbound -Action Allow -Program $Program `
        -Protocol TCP -LocalPort $Port -InterfaceAlias $tailscale.Name -Profile Any | Out-Null
}
# DLNA discovery: TVs/projectors answer the search with UDP from the local network.
New-NetFirewallRule -DisplayName "Grim's Tether (TV discovery)" -Direction Inbound -Action Allow -Program $Program `
    -Protocol UDP -RemoteAddress LocalSubnet -Profile Private, Domain | Out-Null
Write-Host "Firewall rules added for $Program on port $Port."
Start-Sleep -Seconds 2
