# Сборка APK без Gradle: aapt2 + javac + d8 + zipalign + apksigner
#
#   .\build.ps1              — собрать
#   .\build.ps1 -Install     — собрать и установить на подключённый по USB телефон
#
param(
    [string]$Sdk = '',
    [string]$Jdk = '',
    [switch]$Install
)

if (-not $Sdk) {
    if ($env:ANDROID_SDK_ROOT) { $Sdk = $env:ANDROID_SDK_ROOT }
    elseif ($env:ANDROID_HOME) { $Sdk = $env:ANDROID_HOME }
    else { $Sdk = Join-Path $env:USERPROFILE 'android-tools\sdk' }
}
if (-not $Jdk) {
    if ($env:JAVA_HOME -and (Test-Path (Join-Path $env:JAVA_HOME 'bin\javac.exe'))) { $Jdk = $env:JAVA_HOME }
    else { $Jdk = Join-Path $env:USERPROFILE 'android-tools\jdk' }
}

$ErrorActionPreference = 'Stop'
$proj = $PSScriptRoot
$root = Split-Path $proj -Parent
$work = Join-Path $env:LOCALAPPDATA 'localchat-build'
$bt = Join-Path $Sdk 'build-tools\34.0.0'
$platform = Join-Path $Sdk 'platforms\android-34\android.jar'

function Fail($msg) {
    Write-Host ""
    Write-Host "  ОШИБКА: $msg" -ForegroundColor Red
    Write-Host ""
    exit 1
}

# запуск инструмента, который пишет в stderr (PowerShell зря считает это ошибкой)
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

if (-not (Test-Path (Join-Path $bt 'aapt2.exe'))) { Fail "не найден Android build-tools 34 в $Sdk`n  Запустите setup-tools.ps1 или укажите -Sdk" }
if (-not (Test-Path $platform)) { Fail "не найден platforms\android-34 в $Sdk" }
if (-not (Test-Path (Join-Path $Jdk 'bin\javac.exe'))) { Fail "не найден JDK в $Jdk" }

$env:JAVA_HOME = $Jdk

# версия приложения и адрес обновлений
$vCode = '1'
$vName = '1.0'
$verFile = Join-Path $proj 'version.txt'
if (Test-Path $verFile) {
    $vl = @(Get-Content $verFile | Where-Object { $_.Trim().Length -gt 0 } | ForEach-Object { $_.Trim() })
    if ($vl.Count -ge 1) { $vCode = $vl[0] }
    if ($vl.Count -ge 2) { $vName = $vl[1] }
}
$repo = ''
$repoFile = Join-Path $proj 'update-repo.txt'
if (Test-Path $repoFile) { $repo = (Get-Content $repoFile -Raw).Trim() }
if ($repo) { $updUrl = "https://github.com/$repo/releases/latest/download/version.json" } else { $updUrl = '' }

# web/index.html собирается из web/src (стили и скрипты по файлам)
$py = Join-Path $root 'runtime\python\python.exe'
if (Test-Path $py) {
    Write-Host "`n== 0/7 сборка web из src ==" -ForegroundColor Cyan
    & $py (Join-Path $root 'tools\build_web.py')
    if ($LASTEXITCODE -ne 0) { Fail "не удалось собрать web/index.html" }
}

Write-Host "`n== 1/7 подготовка ==" -ForegroundColor Cyan
Write-Host "   версия: $vName ($vCode)"
if ($repo) { Write-Host "   обновления: https://github.com/$repo" }
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
foreach ($d in 'res', 'assets', 'gen', 'classes', 'dex') { New-Item -ItemType Directory -Force (Join-Path $work $d) | Out-Null }
Copy-Item (Join-Path $proj 'AndroidManifest.xml') $work
Copy-Item (Join-Path $proj 'res\*') (Join-Path $work 'res') -Recurse -Force
Copy-Item (Join-Path $proj 'java') (Join-Path $work 'java') -Recurse -Force
Copy-Item (Join-Path $root 'web\*') (Join-Path $work 'assets') -Recurse -Force
# исходники web/src не нужны в APK
$assetsSrc = Join-Path $work 'assets\src'
if (Test-Path $assetsSrc) { Remove-Item $assetsSrc -Recurse -Force -ErrorAction SilentlyContinue }
# установщик клиента для ТВ раздаётся телефоном как /app.apk
$clientApk = Join-Path $root 'android-client\CleanLink-Client-TV.apk'
if (-not (Test-Path $clientApk)) { $clientApk = Join-Path $root 'android-client\CleanLink-TV.apk' }
if (Test-Path $clientApk) {
    Copy-Item $clientApk (Join-Path $work 'assets\client.apk') -Force
    Write-Host "   клиент ТВ: $(Split-Path $clientApk -Leaf)"
} else {
    Write-Host "   клиент ТВ не собран (android-client\build-client.ps1)" -ForegroundColor Yellow
}
Get-ChildItem (Join-Path $work 'assets') -Filter '_*' -File | Remove-Item -Force

# номер версии проставляем прямо в копию манифеста: aapt2 --version-code
# не переопределяет значение, если оно уже указано в манифесте
$maniPath = Join-Path $work 'AndroidManifest.xml'
$mani = [IO.File]::ReadAllText($maniPath)
$mani = [regex]::Replace($mani, 'android:versionCode="[^"]*"', 'android:versionCode="' + $vCode + '"')
$mani = [regex]::Replace($mani, 'android:versionName="[^"]*"', 'android:versionName="' + $vName + '"')
[IO.File]::WriteAllText($maniPath, $mani, (New-Object Text.UTF8Encoding($false)))

# адрес проверки обновлений зашивается в ресурсы
$updXml = '<?xml version="1.0" encoding="utf-8"?>' + "`r`n" + '<resources>' + "`r`n" +
    '    <string name="update_url" translatable="false">' + $updUrl + '</string>' + "`r`n" +
    '</resources>' + "`r`n"
[IO.File]::WriteAllText((Join-Path $work 'res\values\update.xml'), $updXml, (New-Object Text.UTF8Encoding($false)))

# тема ntfy для публикации адреса в интернете
$topic = ''
$topicFile = Join-Path $proj 'ntfy-topic.txt'
if (Test-Path $topicFile) { $topic = (Get-Content $topicFile -Raw).Trim() }
$pubXml = '<?xml version="1.0" encoding="utf-8"?>' + "`r`n" + '<resources>' + "`r`n" +
    '    <string name="ntfy_topic" translatable="false">' + $topic + '</string>' + "`r`n" +
    '</resources>' + "`r`n"
[IO.File]::WriteAllText((Join-Path $work 'res\values\publish.xml'), $pubXml, (New-Object Text.UTF8Encoding($false)))

Write-Host "== 2/7 ресурсы и assets ==" -ForegroundColor Cyan
Invoke-Tool (Join-Path $bt 'aapt2.exe') @(
    'compile', '--dir', (Join-Path $work 'res'), '-o', (Join-Path $work 'res.zip')
) 'aapt2 compile' | Out-Null

Invoke-Tool (Join-Path $bt 'aapt2.exe') @(
    'link',
    '-I', $platform,
    '--manifest', (Join-Path $work 'AndroidManifest.xml'),
    '-A', (Join-Path $work 'assets'),
    '--java', (Join-Path $work 'gen'),
    '-o', (Join-Path $work 'base.apk'),
    '--min-sdk-version', '24',
    '--target-sdk-version', '34',
    '--version-code', $vCode,
    '--version-name', $vName,
    (Join-Path $work 'res.zip')
) 'aapt2 link' | Out-Null

# aapt2 на Windows записывает вложенные assets с обратным слэшем
# (assets\vendor\qrcode.js): getAssets().open("vendor/qrcode.js") не находит
# файл, а apksigner считает v1-подпись битой. Имя не меняет длину, поэтому
# правим байты прямо в zip (заголовок записи + центральный каталог).
# Пересобирать zip нельзя: Android 11+ требует resources.arsc без сжатия,
# а System.IO.Compression всегда пишет deflate и ломает установку
# («Targeting R+ requires the resources.arsc ... stored uncompressed»).
$baseApk = Join-Path $work 'base.apk'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$needFix = $false
$zipProbe = [System.IO.Compression.ZipFile]::OpenRead($baseApk)
try {
    foreach ($entry in $zipProbe.Entries) {
        if ($entry.FullName.Contains('\')) { $needFix = $true; break }
    }
} finally {
    $zipProbe.Dispose()
}

if ($needFix) {
    $raw = [IO.File]::ReadAllBytes($baseApk)

    # конец центрального каталога: PK\x05\x06
    $eocd = -1
    for ($i = $raw.Length - 22; $i -ge 0; $i--) {
        if ($raw[$i] -eq 0x50 -and $raw[$i+1] -eq 0x4B -and $raw[$i+2] -eq 0x05 -and $raw[$i+3] -eq 0x06) { $eocd = $i; break }
    }
    if ($eocd -lt 0) { Fail 'в APK не найден EOCD' }
    $cdCount = [BitConverter]::ToUInt16($raw, $eocd + 10)
    $cdOff = [int][BitConverter]::ToUInt32($raw, $eocd + 16)

    $patched = 0
    $pos = $cdOff
    for ($n = 0; $n -lt $cdCount; $n++) {
        if (-not ($raw[$pos] -eq 0x50 -and $raw[$pos+1] -eq 0x4B -and $raw[$pos+2] -eq 0x01 -and $raw[$pos+3] -eq 0x02)) {
            Fail 'битый центральный каталог APK'
        }
        $nameLen = [BitConverter]::ToUInt16($raw, $pos + 28)
        $extraLen = [BitConverter]::ToUInt16($raw, $pos + 30)
        $commentLen = [BitConverter]::ToUInt16($raw, $pos + 32)
        $localOff = [int][BitConverter]::ToUInt32($raw, $pos + 42)

        # имя в центральном каталоге
        for ($k = 0; $k -lt $nameLen; $k++) {
            if ($raw[$pos + 46 + $k] -eq 0x5C) { $raw[$pos + 46 + $k] = 0x2F; $patched++ }
        }
        # имя в локальном заголовке
        if ($raw[$localOff] -eq 0x50 -and $raw[$localOff+1] -eq 0x4B -and $raw[$localOff+2] -eq 0x03 -and $raw[$localOff+3] -eq 0x04) {
            $lnLen = [BitConverter]::ToUInt16($raw, $localOff + 26)
            for ($k = 0; $k -lt $lnLen; $k++) {
                if ($raw[$localOff + 30 + $k] -eq 0x5C) { $raw[$localOff + 30 + $k] = 0x2F; $patched++ }
            }
        } else {
            Fail 'битый локальный заголовок APK'
        }
        $pos += 46 + $nameLen + $extraLen + $commentLen
    }
    if ($patched -eq 0) { Fail 'в APK есть пути с обратным слэшем, но заменить их не удалось' }
    [IO.File]::WriteAllBytes($baseApk, $raw)
    Write-Host "   обратных слэшей в путях исправлено: $patched"

    # чтение всех записей проверяет CRC — убеждаемся, что правка ничего не сломала
    $zipCheck = [System.IO.Compression.ZipFile]::OpenRead($baseApk)
    try {
        foreach ($entry in $zipCheck.Entries) {
            $stream = $entry.Open()
            $buffer = New-Object byte[] 8192
            while ($stream.Read($buffer, 0, $buffer.Length) -gt 0) { }
            $stream.Dispose()
        }
    } finally {
        $zipCheck.Dispose()
    }
} else {
    Write-Host "   пути assets в порядке (обратных слэшей нет)"
}

Write-Host "== 3/7 java -> class ==" -ForegroundColor Cyan
$sources = @(Get-ChildItem (Join-Path $work 'gen'), (Join-Path $work 'java') -Recurse -Filter *.java | ForEach-Object { $_.FullName })
$javacArgs = @('-encoding', 'UTF-8', '-source', '8', '-target', '8', '-classpath', $platform,
               '-nowarn', '-Xlint:-options', '-d', (Join-Path $work 'classes')) + $sources
Invoke-Tool (Join-Path $Jdk 'bin\javac.exe') $javacArgs 'javac' | Out-Null

Write-Host "== 4/7 dex ==" -ForegroundColor Cyan
Invoke-Tool (Join-Path $Jdk 'bin\jar.exe') @(
    'cf', (Join-Path $work 'classes.jar'), '-C', (Join-Path $work 'classes'), '.'
) 'jar' | Out-Null
Invoke-Tool (Join-Path $bt 'd8.bat') @(
    '--lib', $platform, '--min-api', '24',
    '--output', (Join-Path $work 'dex'), (Join-Path $work 'classes.jar')
) 'd8' | Out-Null

Write-Host "== 5/7 упаковка ==" -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open((Join-Path $work 'base.apk'), 'Update')
$entry = $zip.CreateEntry('classes.dex', [System.IO.Compression.CompressionLevel]::Optimal)
$stream = $entry.Open()
$dex = [System.IO.File]::ReadAllBytes((Join-Path $work 'dex\classes.dex'))
$stream.Write($dex, 0, $dex.Length)
$stream.Close()
$zip.Dispose()

Invoke-Tool (Join-Path $bt 'zipalign.exe') @(
    '-f', '-p', '4', (Join-Path $work 'base.apk'), (Join-Path $work 'aligned.apk')
) 'zipalign' | Out-Null

Write-Host "== 6/7 подпись ==" -ForegroundColor Cyan
$ks = Join-Path $proj 'debug.keystore'
if (-not (Test-Path $ks)) {
    Invoke-Tool (Join-Path $Jdk 'bin\keytool.exe') @(
        '-genkeypair', '-keystore', $ks, '-storepass', 'android',
        '-alias', 'androiddebugkey', '-keypass', 'android',
        '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
        '-dname', 'CN=Android Debug,O=Android,C=US'
    ) 'keytool' | Out-Null
}
Invoke-Tool (Join-Path $bt 'apksigner.bat') @(
    'sign', '--ks', $ks, '--ks-pass', 'pass:android', '--key-pass', 'pass:android',
    '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true',
    '--out', (Join-Path $work 'app.apk'), (Join-Path $work 'aligned.apk')
) 'apksigner sign' | Out-Null

Write-Host "== 7/7 результат ==" -ForegroundColor Cyan
Invoke-Tool (Join-Path $bt 'apksigner.bat') @('verify', (Join-Path $work 'app.apk')) 'apksigner verify' | Out-Null

$apkOut = Join-Path $proj 'localchat.apk'
Copy-Item (Join-Path $work 'app.apk') $apkOut -Force
Copy-Item (Join-Path $work 'app.apk') (Join-Path $root 'CleanLink-Server.apk') -Force
Copy-Item (Join-Path $work 'app.apk') (Join-Path $root 'CleanLink.apk') -Force
Copy-Item (Join-Path $work 'app.apk') (Join-Path $root 'localchat.apk') -Force

$size = [math]::Round((Get-Item $apkOut).Length / 1KB)
Write-Host ""
Write-Host "  Готово: $apkOut ($size КБ)" -ForegroundColor Green
Write-Host "  Копия:  $(Join-Path $root 'CleanLink-Server.apk')" -ForegroundColor Green

if ($Install) {
    $adb = Join-Path $Sdk 'platform-tools\adb.exe'
    Write-Host ""
    Write-Host "== установка на телефон ==" -ForegroundColor Cyan
    $devices = Invoke-Tool $adb @('devices') 'adb devices'
    $devices | ForEach-Object { Write-Host $_ }
    $count = @($devices | Where-Object { $_ -match '\sdevice$' }).Count
    if ($count -eq 0) {
        Write-Host "  Телефон не найден. Включите «Отладка по USB» и подключите кабель." -ForegroundColor Yellow
        exit 1
    }
    Invoke-Tool $adb @('install', '-r', $apkOut) 'adb install' | ForEach-Object { Write-Host $_ }
    Write-Host "  Установлено. Ищите на телефоне «CleanLink»." -ForegroundColor Green
}
Write-Host ""
