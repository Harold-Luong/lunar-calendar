# Convert the downloaded Gaia EDR3 panorama into the two offline textures.
# Source and license in src/astronomy/GAIA.md. Requires Windows PowerShell.
param([string]$Source = "$PSScriptRoot\..\src-tauri\target\gaia-8k.png")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
if ((Get-FileHash -LiteralPath $Source -Algorithm SHA256).Hash -ne 'F2F312CFEE220E60C4644BA8E6328732AEDBCBF84B0376ABA2E0E47AED56F6F4') {
    throw 'Unexpected input. See GAIA.md for the source file.'
}
$folder = (Resolve-Path "$PSScriptRoot\..\src\astronomy\maps").Path
$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$options = [System.Drawing.Imaging.EncoderParameters]::new(1)
$options.Param[0] = [System.Drawing.Imaging.EncoderParameter]::new([System.Drawing.Imaging.Encoder]::Quality, [long]91)
$image = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $Source).Path)
try {
    foreach ($width in 8000,4000) {
        $path = Join-Path $folder "gaia-edr3-$width.jpg"
        $bitmap = [System.Drawing.Bitmap]::new($width, ($width / 2), [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        try {
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
            $graphics.DrawImage($image, 0, 0, $width, ($width / 2))
            $bitmap.Save($path, $jpeg, $options)
            Get-Item -LiteralPath $path | Select-Object Name,Length
        } finally {
            $graphics.Dispose()
            $bitmap.Dispose()
        }
    }
} finally {
    $image.Dispose()
    $options.Dispose()
}
