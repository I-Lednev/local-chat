# Снимает блокировку входящих подключений в брандмауэре Windows.
# Нужен администратор — окно UAC появится само.

$ErrorActionPreference = 'Stop'

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Start-Process powershell -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $PSCommandPath)
    exit
}

$port = 8080
try {
    $cfg = Get-Content (Join-Path $PSScriptRoot 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($cfg.port) { $port = [int]$cfg.port }
} catch { }

$rule = "Личный чат (входящие TCP $port)"
Remove-NetFirewallRule -DisplayName $rule -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $rule -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -Profile Any | Out-Null

$ruleUdp = "Личный чат (автопоиск UDP 8099)"
Remove-NetFirewallRule -DisplayName $ruleUdp -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $ruleUdp -Direction Inbound -Action Allow -Protocol UDP -LocalPort 8099 -Profile Any | Out-Null

Write-Host ""
Write-Host "  Готово: разрешены входящие TCP $port и UDP 8099 (автопоиск)." -ForegroundColor Green
Write-Host "  Теперь телефон в этой же сети сможет открыть чат и найти компьютер."
Write-Host ""
Read-Host "Нажмите Enter, чтобы закрыть"
