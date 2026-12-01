# Собирает APK (и архив для ПК), выкладывает релиз на GitHub.
#
#   .\publish.ps1                          — выпустить версию из version.txt
#   .\publish.ps1 -VersionCode 3 -VersionName 1.2 -Notes "что нового"
#   .\publish.ps1 -SkipBuild               — только выложить уже собранное
#
param(
    [int]$VersionCode = 0,
    [string]$VersionName = '',
    [string]$Notes = '',
    [switch]$SkipBuild,
    [switch]$SkipPc
)

$ErrorActionPreference = 'Stop'
$proj = $PSScriptRoot
$root = Split-Path $proj -Parent

# gh/git ищем в PATH, а если нет — в локальной папке android-tools
$gh = (Get-Command gh.exe -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = Join-Path $env:USERPROFILE 'android-tools\gh\bin\gh.exe' }
$git = (Get-Command git.exe -ErrorAction SilentlyContinue).Source
if (-not $git) { $git = Join-Path $env:USERPROFILE 'android-tools\git\cmd\git.exe' }

$repo = (Get-Content (Join-Path $proj 'update-repo.txt') -Raw).Trim()
if (-not $repo) { throw 'в android\update-repo.txt не указан репозиторий (owner/name)' }

# --- версия ---
$verFile = Join-Path $proj 'version.txt'
$vl = @(Get-Content $verFile | Where-Object { $_.Trim().Length -gt 0 } | ForEach-Object { $_.Trim() })
$code = if ($VersionCode -gt 0) { $VersionCode } else { [int]$vl[0] }
$name = if ($VersionName) { $VersionName } else { $vl[1] }
Write-Host ""
Write-Host "  Версия $name (код $code)" -ForegroundColor Cyan
[IO.File]::WriteAllText($verFile, "$code`r`n$name`r`n", (New-Object Text.UTF8Encoding($false)))

if (-not $SkipBuild) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $proj 'build.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'сборка не удалась' }
}

$apk = Join-Path $proj 'localchat.apk'
if (-not (Test-Path $apk)) { throw "нет файла $apk" }

$out = Join-Path $env:TEMP ("lc-release-" + (Get-Date).ToString('yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $out | Out-Null

Copy-Item $apk (Join-Path $out 'LocalChat.apk') -Force

$ver = [ordered]@{
    versionCode = $code
    versionName = $name
    apk         = 'LocalChat.apk'
    notes       = $Notes
    published   = (Get-Date).ToString('yyyy-MM-dd HH:mm')
} | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $out 'version.json'), $ver, (New-Object Text.UTF8Encoding($false)))
[IO.File]::WriteAllText((Join-Path $out 'notes.md'), $Notes, (New-Object Text.UTF8Encoding($false)))

$assets = @((Join-Path $out 'LocalChat.apk'), (Join-Path $out 'version.json'))

# клиент для телевизора — отдельное приложение
$tvApk = Join-Path $root 'android-client\CleanLink-TV.apk'
if (Test-Path $tvApk) {
    Copy-Item $tvApk (Join-Path $out 'CleanLink-TV.apk') -Force
    $assets += (Join-Path $out 'CleanLink-TV.apk')
    Write-Host "  клиент ТВ: CleanLink-TV.apk" -ForegroundColor DarkGray
}

if (-not $SkipPc) {
    $pcDir = Join-Path $out 'pc'
    New-Item -ItemType Directory -Force $pcDir | Out-Null
    Copy-Item (Join-Path $root 'CleanLink.exe') $pcDir
    Copy-Item (Join-Path $root 'server.py') $pcDir
    Copy-Item (Join-Path $root 'config.json') $pcDir
    Copy-Item (Join-Path $root 'README.md') $pcDir
    Copy-Item (Join-Path $root 'start.cmd') $pcDir
    Copy-Item (Join-Path $root 'stop.cmd') $pcDir
    Copy-Item (Join-Path $root 'allow-firewall.cmd') $pcDir
    Copy-Item (Join-Path $root 'firewall.ps1') $pcDir
    Copy-Item (Join-Path $root 'web') $pcDir -Recurse
    Copy-Item (Join-Path $root 'runtime') $pcDir -Recurse
    $zip = Join-Path $out 'local-chat-pc.zip'
    Compress-Archive -Path (Join-Path $pcDir '*') -DestinationPath $zip -CompressionLevel Optimal
    $assets += $zip
    Write-Host ("  архив для ПК: {0:N1} МБ" -f ((Get-Item $zip).Length / 1MB))
}

# --- git ---
if (Test-Path (Join-Path $root '.git')) {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    Push-Location $root
    & $git add -A
    & $git -c user.name='LocalChat' -c user.email='localchat@local' commit -m "Версия $name" | Out-Null
    & $git push origin HEAD | Out-Null
    if ($LASTEXITCODE -eq 0) { Write-Host "  исходники отправлены в git" -ForegroundColor DarkGray }
    else { Write-Host "  git push не удался" -ForegroundColor Yellow }
    Pop-Location
    $ErrorActionPreference = $prevEap
}

# --- релиз ---
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& $gh release view "v$name" -R $repo 2>&1 | Out-Null
if ($LASTEXITCODE -eq 0) {
    Write-Host "  релиз v$name уже есть — перезаписываю"
    & $gh release delete "v$name" -R $repo --yes --cleanup-tag 2>&1 | Out-Null
}

$releaseArgs = @('release', 'create', "v$name") + $assets + @(
    '-R', $repo,
    '--title', "Версия $name",
    '--notes-file', (Join-Path $out 'notes.md'),
    '--latest'
)
$outLines = & $gh @releaseArgs 2>&1
$releaseCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap
if ($releaseCode -ne 0) {
    $outLines | ForEach-Object { Write-Host $_ }
    throw 'не удалось создать релиз'
}

Write-Host ""
Write-Host "  Готово: https://github.com/$repo/releases/tag/v$name" -ForegroundColor Green
Write-Host "  Телефон увидит версию $name в настройках → «Проверить обновления»." -ForegroundColor Green
Write-Host ""
