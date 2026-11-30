# Рисует иконки приложения (mipmap) в res/
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$res = Join-Path $PSScriptRoot 'res'

function RoundRect([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    if ($d -gt $w) { $d = $w }
    if ($d -gt $h) { $d = $h }
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

function New-IconBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)
    $k = [single]($size / 256.0)

    $bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 11, 15, 20))
    $g.FillPath($bg, (RoundRect 0 0 $size $size (112 * $k)))

    $blue = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 76, 154, 255))
    $g.FillPath($blue, (RoundRect (56 * $k) (86 * $k) (148 * $k) (96 * $k) (44 * $k)))

    $tail = New-Object System.Drawing.Drawing2D.GraphicsPath
    $pts = @(
        (New-Object System.Drawing.PointF((80 * $k), (168 * $k))),
        (New-Object System.Drawing.PointF((78 * $k), (208 * $k))),
        (New-Object System.Drawing.PointF((128 * $k), (176 * $k)))
    )
    $tail.AddPolygon($pts)
    $g.FillPath($blue, $tail)

    $dark = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 11, 15, 20))
    $d = 22 * $k
    foreach ($cx in 104, 134, 164) {
        $g.FillEllipse($dark, [single](($cx * $k) - ($d / 2)), [single]((134 * $k) - ($d / 2)), [single]$d, [single]$d)
    }

    $bg.Dispose(); $blue.Dispose(); $dark.Dispose(); $g.Dispose()
    return $bmp
}

$map = @(
    @{ dir = 'mipmap-mdpi';    size = 48 },
    @{ dir = 'mipmap-hdpi';    size = 72 },
    @{ dir = 'mipmap-xhdpi';   size = 96 },
    @{ dir = 'mipmap-xxhdpi';  size = 144 },
    @{ dir = 'mipmap-xxxhdpi'; size = 192 }
)

foreach ($m in $map) {
    $dir = Join-Path $res $m.dir
    New-Item -ItemType Directory -Force $dir | Out-Null
    $bmp = New-IconBitmap $m.size
    $bmp.Save((Join-Path $dir 'ic_launcher.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Host ("  " + $m.dir + " -> " + $m.size + "px")
}

Write-Host "Иконки готовы."
