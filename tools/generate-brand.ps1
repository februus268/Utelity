param(
    [string]$OutputDirectory = (Join-Path (Split-Path -Parent $PSScriptRoot) 'extension/icons')
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function New-RoundedPath {
    param([single]$X, [single]$Y, [single]$Width, [single]$Height, [single]$Radius)
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $diameter = 2 * $Radius
    $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
    $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
    $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    return $path
}

function Initialize-BrandGraphics {
    param([System.Drawing.Graphics]$Graphics)
    $Graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $Graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $Graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $Graphics.Clear([System.Drawing.Color]::Transparent)
}

function Draw-UtelityMark {
    param([System.Drawing.Graphics]$Graphics)
    $tile = New-RoundedPath 1 1 126 126 28
    $primary = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#4354D8'))
    $mint = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#76F2CF'))
    $stroke = [System.Drawing.Pen]::new([System.Drawing.Color]::White, 15)
    $stroke.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $stroke.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $stroke.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $letter = [System.Drawing.Drawing2D.GraphicsPath]::new()
    try {
        $Graphics.FillPath($primary, $tile)
        $letter.AddLine(35, 38, 35, 66)
        $letter.AddBezier(35, 66, 35, 84, 47, 95, 64, 95)
        $letter.AddBezier(64, 95, 81, 95, 93, 84, 93, 66)
        $letter.AddLine(93, 66, 93, 53)
        $Graphics.DrawPath($stroke, $letter)
        $Graphics.FillEllipse($mint, 85.5, 23.5, 15, 15)
    } finally {
        $tile.Dispose()
        $primary.Dispose()
        $mint.Dispose()
        $stroke.Dispose()
        $letter.Dispose()
    }
}

New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$master = [System.Drawing.Bitmap]::new(512, 512, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$masterGraphics = [System.Drawing.Graphics]::FromImage($master)
try {
    Initialize-BrandGraphics $masterGraphics
    $masterGraphics.ScaleTransform(4, 4)
    Draw-UtelityMark $masterGraphics

    foreach ($size in @(16, 32, 48, 128)) {
        $bitmap = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        try {
            Initialize-BrandGraphics $graphics
            $graphics.DrawImage($master, 0, 0, $size, $size)
            $bitmap.Save((Join-Path $OutputDirectory "icon$size.png"), [System.Drawing.Imaging.ImageFormat]::Png)
        } finally {
            $graphics.Dispose()
            $bitmap.Dispose()
        }
    }

    $wordmark = [System.Drawing.Bitmap]::new(568, 200, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($wordmark)
    $background = New-RoundedPath 0 0 284 100 22
    $navy = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#18243E'))
    $white = [System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml('#F8FAFF'))
    $font = [System.Drawing.Font]::new('Segoe UI', 43, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $format = [System.Drawing.StringFormat]::new([System.Drawing.StringFormat]::GenericTypographic)
    $format.LineAlignment = [System.Drawing.StringAlignment]::Center
    try {
        Initialize-BrandGraphics $graphics
        $graphics.ScaleTransform(2, 2)
        $graphics.FillPath($navy, $background)
        $graphics.DrawImage($master, 14, 14, 72, 72)
        $graphics.DrawString('Utelity', $font, $white, [System.Drawing.RectangleF]::new(100, 0, 180, 100), $format)
        $wordmark.Save((Join-Path $OutputDirectory 'wordmark.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $format.Dispose()
        $font.Dispose()
        $white.Dispose()
        $navy.Dispose()
        $background.Dispose()
        $graphics.Dispose()
        $wordmark.Dispose()
    }
} finally {
    $masterGraphics.Dispose()
    $master.Dispose()
}
