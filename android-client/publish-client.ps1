# Собирает CleanLink Client (ТВ) и выкладывает отдельный релиз client-v*.
#
#   .\publish-client.ps1                      — версия из version.txt
#   .\publish-client.ps1 -VersionCode 3 -VersionName 1.2 -Notes "что нового"
#   .\publish-client.ps1 -SkipBuild           — только выложить уже собранное
param(
    [int]$VersionCode = 0,
    [string]$VersionName = '',
    [string]$Notes = '',
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$proj = $PSScriptRoot
$root = Split-Path $proj -Parent
$android = Join-Path $root 'android'

$gh = (Get-Command gh.exe -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = Join-Path $env:USERPROFILE 'android-tools\gh\bin\gh.exe' }
$git = (Get-Command git.exe -ErrorAction SilentlyContinue).Source
if (-not $git) { $git = Join-Path $env:USERPROFILE 'android-tools\git\cmd\git.exe' }

$repo = (Get-Content (Join-Path $android 'update-repo.txt') -Raw).Trim()
if (-not $repo) { throw 'в android\update-repo.txt не указан репозиторий (owner/name)' }

$verFile = Join-Path $proj 'version.txt'
$vl = @(Get-Content $verFile | Where-Object { $_.Trim().Length -gt 0 } | ForEach-Object { $_.Trim() })
$code = if ($VersionCode -gt 0) { $VersionCode } else { [int]$vl[0] }
$name = if ($VersionName) { $VersionName } else { $vl[1] }
Write-Host ""
Write-Host "  CleanLink Client $name (код $code)" -ForegroundColor Cyan
[IO.File]::WriteAllText($verFile, "$code`r`n$name`r`n", (New-Object Text.UTF8Encoding($false)))

if (-not $SkipBuild) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $proj 'build-client.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'сборка клиента не удалась' }
}

$apk = Join-Path $proj 'CleanLink-Client-TV.apk'
if (-not (Test-Path $apk)) { throw "нет файла $apk" }

$out = Join-Path $env:TEMP ("cl-client-" + (Get-Date).ToString('yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force -Path $out | Out-Null
Copy-Item $apk (Join-Path $out 'CleanLink-Client-TV.apk') -Force

$ver = [ordered]@{
    versionCode = $code
    versionName = $name
    apk         = 'CleanLink-Client-TV.apk'
    notes       = $Notes
    published   = (Get-Date).ToString('yyyy-MM-dd HH:mm')
} | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $out 'client-version.json'), $ver, (New-Object Text.UTF8Encoding($false)))
[IO.File]::WriteAllText((Join-Path $out 'notes.md'), $Notes, (New-Object Text.UTF8Encoding($false)))

$assets = @((Join-Path $out 'CleanLink-Client-TV.apk'), (Join-Path $out 'client-version.json'))

# --- git ---
if (Test-Path (Join-Path $root '.git')) {
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    Push-Location $root
    & $git add -A
    & $git -c user.name='LocalChat' -c user.email='localchat@local' commit -m "Client $name" | Out-Null
    & $git push origin HEAD | Out-Null
    if ($LASTEXITCODE -eq 0) { Write-Host "  исходники отправлены в git" -ForegroundColor DarkGray }
    else { Write-Host "  git push не удался" -ForegroundColor Yellow }
    Pop-Location
    $ErrorActionPreference = $prevEap
}

# --- релиз ---
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$tag = "client-v$name"
& $gh release view $tag -R $repo 2>&1 | Out-Null
if ($LASTEXITCODE -eq 0) {
    Write-Host "  релиз $tag уже есть — перезаписываю"
    & $gh release delete $tag -R $repo --yes --cleanup-tag 2>&1 | Out-Null
}

$releaseArgs = @('release', 'create', $tag) + $assets + @(
    '-R', $repo,
    '--title', "CleanLink Client $name",
    '--notes-file', (Join-Path $out 'notes.md'),
    '--latest=false'
)
$outLines = & $gh @releaseArgs 2>&1
$releaseCode = $LASTEXITCODE
$ErrorActionPreference = $prevEap
if ($releaseCode -ne 0) {
    $outLines | ForEach-Object { Write-Host $_ }
    throw 'не удалось создать релиз клиента'
}

Write-Host ""
Write-Host "  Готово: https://github.com/$repo/releases/tag/$tag" -ForegroundColor Green
Write-Host "  Клиент ТВ увидит версию $name." -ForegroundColor Green
Write-Host ""
