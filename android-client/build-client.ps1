# Сборка клиента для Android TV / Google TV (без Gradle).
#   .\build-client.ps1
# Результат: android-client\CleanLink-TV.apk

param(
    [string]$Sdk = '',
    [string]$Jdk = ''
)

$ErrorActionPreference = 'Stop'

if (-not $Sdk) {
    if ($env:ANDROID_SDK_ROOT) { $Sdk = $env:ANDROID_SDK_ROOT }
    elseif ($env:ANDROID_HOME) { $Sdk = $env:ANDROID_HOME }
    else { $Sdk = Join-Path $env:USERPROFILE 'android-tools\sdk' }
}
if (-not $Jdk) {
    if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME 'bin\javac.exe'))) { $Jdk = $env:JAVA_HOME }
    else { $Jdk = Join-Path $env:USERPROFILE 'android-tools\jdk' }
}

$proj = $PSScriptRoot
$root = Split-Path $proj -Parent
$work = Join-Path $env:LOCALAPPDATA 'cleanlink-tv-build'
$bt = Join-Path $Sdk 'build-tools\34.0.0'
$platform = Join-Path $Sdk 'platforms\android-34\android.jar'
$keystore = Join-Path $root 'android\debug.keystore'

function Fail($msg) {
    Write-Host ""
    Write-Host "  ОШИБКА: $msg" -ForegroundColor Red
    Write-Host ""
    exit 1
}

function Invoke-Tool([string]$exe, [string[]]$toolArgs, [string]$name) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $output = & $exe @toolArgs 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -ne 0) {
        $output | ForEach-Object { Write-Host $_ }
        Fail "$name (код $code)"
    }
    return $output
}

if (-not (Test-Path (Join-Path $bt 'aapt2.exe'))) { Fail "не найден build-tools 34 в $Sdk" }
if (-not (Test-Path $platform)) { Fail "не найден platforms\android-34 в $Sdk" }
if (-not (Test-Path (Join-Path $Jdk 'bin\javac.exe'))) { Fail "не найден JDK в $Jdk" }

$env:JAVA_HOME = $Jdk
$vCode = '1'
$vName = '1.0'
$verFile = Join-Path $proj 'version.txt'
if (Test-Path $verFile) {
    $vl = @(Get-Content $verFile | Where-Object { $_.Trim().Length -gt 0 } | ForEach-Object { $_.Trim() })
    if ($vl.Count -ge 1) { $vCode = $vl[0] }
    if ($vl.Count -ge 2) { $vName = $vl[1] }
}

Write-Host "`n== 1/5 подготовка ==" -ForegroundColor Cyan
Write-Host "   CleanLink Client $vName ($vCode)"
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
foreach ($d in 'res', 'gen', 'classes', 'dex') { New-Item -ItemType Directory -Force (Join-Path $work $d) | Out-Null }
Copy-Item (Join-Path $proj 'AndroidManifest.xml') $work
Copy-Item (Join-Path $proj 'res\*') (Join-Path $work 'res') -Recurse -Force
Copy-Item (Join-Path $proj 'java') (Join-Path $work 'java') -Recurse -Force

$maniPath = Join-Path $work 'AndroidManifest.xml'
$mani = [IO.File]::ReadAllText($maniPath)
$mani = [regex]::Replace($mani, 'android:versionCode="[^"]*"', 'android:versionCode="' + $vCode + '"')
$mani = [regex]::Replace($mani, 'android:versionName="[^"]*"', 'android:versionName="' + $vName + '"')
[IO.File]::WriteAllText($maniPath, $mani, (New-Object Text.UTF8Encoding($false)))

Write-Host "== 2/5 ресурсы ==" -ForegroundColor Cyan
Invoke-Tool (Join-Path $bt 'aapt2.exe') @(
    'compile', '--dir', (Join-Path $work 'res'), '-o', (Join-Path $work 'res.zip')
) 'aapt2 compile' | Out-Null

Invoke-Tool (Join-Path $bt 'aapt2.exe') @(
    'link',
    '-I', $platform,
    '--manifest', (Join-Path $work 'AndroidManifest.xml'),
    '--java', (Join-Path $work 'gen'),
    '-o', (Join-Path $work 'base.apk'),
    '--min-sdk-version', '24',
    '--target-sdk-version', '34',
    '--version-code', $vCode,
    '--version-name', $vName,
    (Join-Path $work 'res.zip')
) 'aapt2 link' | Out-Null

Write-Host "== 3/5 java -> class ==" -ForegroundColor Cyan
$sources = @(Get-ChildItem (Join-Path $work 'gen'), (Join-Path $work 'java') -Recurse -Filter *.java | ForEach-Object { $_.FullName })
Invoke-Tool (Join-Path $Jdk 'bin\javac.exe') (@('-encoding', 'UTF-8', '-source', '8', '-target', '8',
    '-classpath', $platform, '-nowarn', '-Xlint:-options',
    '-d', (Join-Path $work 'classes')) + $sources) 'javac' | Out-Null

Write-Host "== 4/5 dex и упаковка ==" -ForegroundColor Cyan
Invoke-Tool (Join-Path $Jdk 'bin\jar.exe') @(
    'cf', (Join-Path $work 'classes.jar'), '-C', (Join-Path $work 'classes'), '.'
) 'jar' | Out-Null
Invoke-Tool (Join-Path $bt 'd8.bat') @(
    '--lib', $platform, '--min-api', '24',
    '--output', (Join-Path $work 'dex'), (Join-Path $work 'classes.jar')
) 'd8' | Out-Null

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open((Join-Path $work 'base.apk'), 'Update')
$entry = $zip.CreateEntry('classes.dex', [System.IO.Compression.CompressionLevel]::Optimal)
$stream = $entry.Open()
$dex = [IO.File]::ReadAllBytes((Join-Path $work 'dex\classes.dex'))
$stream.Write($dex, 0, $dex.Length)
$stream.Close()
$zip.Dispose()

Invoke-Tool (Join-Path $bt 'zipalign.exe') @(
    '-f', '-p', '4', (Join-Path $work 'base.apk'), (Join-Path $work 'aligned.apk')
) 'zipalign' | Out-Null

Write-Host "== 5/5 подпись ==" -ForegroundColor Cyan
Invoke-Tool (Join-Path $bt 'apksigner.bat') @(
    'sign', '--ks', $keystore, '--ks-pass', 'pass:android', '--key-pass', 'pass:android',
    '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true',
    '--out', (Join-Path $work 'app.apk'), (Join-Path $work 'aligned.apk')
) 'apksigner sign' | Out-Null
Invoke-Tool (Join-Path $bt 'apksigner.bat') @('verify', (Join-Path $work 'app.apk')) 'apksigner verify' | Out-Null

$out = Join-Path $proj 'CleanLink-Client-TV.apk'
Copy-Item (Join-Path $work 'app.apk') $out -Force
Copy-Item (Join-Path $work 'app.apk') (Join-Path $proj 'CleanLink-TV.apk') -Force
$size = [math]::Round((Get-Item $out).Length / 1KB)
Write-Host ""
Write-Host "  Готово: $out ($size КБ)" -ForegroundColor Green
Write-Host ""
