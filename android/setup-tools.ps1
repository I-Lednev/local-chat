# Ставит всё, что нужно для сборки APK: JDK 17 + Android SDK (build-tools, platform-tools, platform 34).
# Качает ~350 МБ, распаковывает в C:\Users\<вы>\android-tools. Права администратора не нужны.
#
#   .\setup-tools.ps1
#
param(
    [string]$Base = (Join-Path $env:USERPROFILE 'android-tools')
)

$ErrorActionPreference = 'Stop'
$dl = Join-Path $Base 'dl'
$sdk = Join-Path $Base 'sdk'
$jdk = Join-Path $Base 'jdk'

New-Item -ItemType Directory -Force $dl | Out-Null
New-Item -ItemType Directory -Force $sdk | Out-Null

function Download($url, $file) {
    if (Test-Path $file) {
        Write-Host "  уже скачано: $(Split-Path $file -Leaf)"
        return
    }
    Write-Host "  качаю $(Split-Path $file -Leaf)…"
    & curl.exe -L --retry 3 --retry-delay 2 -o $file $url
    if ($LASTEXITCODE -ne 0) { throw "не удалось скачать $url" }
}

Write-Host "`n== JDK 17 ==" -ForegroundColor Cyan
Download 'https://api.adoptium.net/v3/binary/latest/17/ga/windows/x64/jdk/hotspot/normal/eclipse' (Join-Path $dl 'jdk17.zip')
if (-not (Test-Path (Join-Path $jdk 'bin\java.exe'))) {
    Write-Host "  распаковываю…"
    & tar.exe -xf (Join-Path $dl 'jdk17.zip') -C $Base
    $unpacked = Get-ChildItem $Base -Directory | Where-Object { $_.Name -like 'jdk-17*' } | Select-Object -First 1
    if (-not $unpacked) { throw "в архиве JDK не нашлась папка jdk-17*" }
    if (Test-Path $jdk) { Remove-Item $jdk -Recurse -Force }
    Move-Item $unpacked.FullName $jdk
}

Write-Host "`n== Android command-line tools ==" -ForegroundColor Cyan
Download 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip' (Join-Path $dl 'cmdline-tools.zip')
$ct = Join-Path $sdk 'cmdline-tools'
if (-not (Test-Path (Join-Path $ct 'latest\bin\sdkmanager.bat'))) {
    Write-Host "  распаковываю…"
    New-Item -ItemType Directory -Force $ct | Out-Null
    & tar.exe -xf (Join-Path $dl 'cmdline-tools.zip') -C $ct
    if (Test-Path (Join-Path $ct 'cmdline-tools')) {
        if (Test-Path (Join-Path $ct 'latest')) { Remove-Item (Join-Path $ct 'latest') -Recurse -Force }
        Move-Item (Join-Path $ct 'cmdline-tools') (Join-Path $ct 'latest')
    }
}

Write-Host "`n== пакеты SDK ==" -ForegroundColor Cyan
$env:JAVA_HOME = $jdk
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$sm = Join-Path $ct 'latest\bin\sdkmanager.bat'
$yes = ("y`r`n" * 40)
$yes | & $sm --sdk_root=$sdk --licenses 2>&1 | Select-Object -Last 2
$yes | & $sm --sdk_root=$sdk --install 'platform-tools' 'build-tools;34.0.0' 'platforms;android-34' 2>&1 | Select-Object -Last 3

Write-Host "`n== проверка ==" -ForegroundColor Cyan
$ok = @(
    (Join-Path $jdk 'bin\javac.exe'),
    (Join-Path $sdk 'build-tools\34.0.0\aapt2.exe'),
    (Join-Path $sdk 'platforms\android-34\android.jar'),
    (Join-Path $sdk 'platform-tools\adb.exe')
)
foreach ($p in $ok) {
    if (Test-Path $p) { Write-Host "  OK   $p" -ForegroundColor Green }
    else { Write-Host "  НЕТ  $p" -ForegroundColor Red }
}

Write-Host ""
Write-Host "  Теперь сборка:  .\build.ps1" -ForegroundColor Green
Write-Host "  С установкой:   .\build.ps1 -Install" -ForegroundColor Green
Write-Host ""
