# Prepare offline 2:1 textures from instrument mosaics. Windows PowerShell 5.1+.
# Use -Fetch to download missing originals (~730 MB) to the ignored build cache.
param([switch]$Fetch)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot
$cache = Join-Path $root 'src-tauri/target/moon-source'
$output = Join-Path $root 'src/astronomy/maps/moons'
New-Item -ItemType Directory -Path $cache,$output -Force | Out-Null

$maps = @'
name,width,file,sha256,url
phobos,1440,mars-phobos.jpg,8ec807b353eb28f44b5aa24b8a887935ee5563f5b63bde2430a9988220f71463,https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/mars---phobos/Mars%20-%20Phobos.jpg
deimos,1440,mars-deimos.jpg,204e89cc7dc128e9fa6ae5f14cc23dc7917a4a8ccab9feff1a9544d22b354dce,https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/mars---deimos/Mars%20-%20Deimos.jpg
io,4096,io.tif,135f88cb645bfdb4e045b380971ab2ba14e230590c96c9c86cfe7310fda881ac,https://planetarymaps.usgs.gov/mosaic/Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif
europa,4096,europa.tif,a323f0c9ccb47d5af9902ea8297fe81f9a9708795645b80801f103c3f7c9a624,https://planetarymaps.usgs.gov/mosaic/Europa_Voyager_GalileoSSI_global_mosaic_500m.tif
ganymede,4096,ganymede.tif,c2c8d9506b8cf8f7a0a90d823d9052e91c8d9885cf7267fdce8de8216f4df888,https://planetarymaps.usgs.gov/mosaic/Ganymede_Voyager_GalileoSSI_global_mosaic_1km.tif
callisto,4096,callisto.tif,e1f0bd2e0e05de605d067d6b5f5ededddaf31ca6c064562a1ca770f15a7dbaa3,https://planetarymaps.usgs.gov/mosaic/Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif
mimas,2048,PIA18437.jpg,303d5653875d507e8859a26d0afdedd0173c7d4e691f27c3266ca63d1aa4f97f,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18437/PIA18437.jpg
enceladus,2048,PIA18435.jpg,5b60d0161efd659f6d95281559ad4b30826fd02ee72944dbb3f8b7679f65ed4d,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18435/PIA18435.jpg
tethys,2048,PIA18439.jpg,aa3c249de2432699157638dae11c6f5c5e22c3dda94dd803af8666269f1a3da4,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18439/PIA18439.jpg
dione,2048,PIA18434.jpg,5e885d0e3bac1e1ee36934063d5c9cdf609dc10ad44677cba31bc9e703b674ff,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18434/PIA18434.jpg
rhea,2048,PIA18438.jpg,4a3f4c5cca6ec558a6dcd664ee818dd700df527fc07fe623d1c56d4e2ae81bc4,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18438/PIA18438.jpg
titan,2048,PIA22770.jpg,fb0bede43c59e34f313ba0306808ef60b10d2793673cf199c277a2f03432f07c,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia22/pia22770/PIA22770.jpg
iapetus,2048,PIA18436.jpg,6e0e1d17a50343d9176912d047392c4f7cd67c48bdb30789918a4ff24d9f683b,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18436/PIA18436.jpg
ariel,1440,uranus-ariel.jpg,fc0f8a59b5c29e44e4a3409e452f0427f5b53b8c9b41c89dc35d28babaae5cee,https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/uranus---ariel/Uranus%20-%20Ariel.jpg
umbriel,1440,uranus-umbriel.jpg,f1378bc2880bb0d4ddad50815083987aab38c9aae630cbd65465c6773495e511,https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/uranus---umbriel/Uranus%20-%20Umbriel.jpg
titania,1440,uranus-titania.jpg,087425752c8f5090965f5a4fac7d50a4c450563edd50b807bbc1d45ebeedd312,https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/uranus---titania/Uranus%20-%20Titania.jpg
oberon,1440,oberon.tif,0d609cc834478c95be1078dff8527634b66bf58afaad8ea59a6c2d8bce64a4d0,https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/uranus---oberon/Uranus%20-%20Oberon.tif
miranda,1440,uranus-miranda.jpg,844b2deb88b8dbc93142bf5b85036ce7dd45db131e6251b4e6a95e179ae44c81,https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/image/uranus---miranda/Uranus%20-%20Miranda.jpg
triton,2048,PIA18668.jpg,eabcd1c5e4170a271d09cd4a525e838063f470ec88844265f916f42b8dfbd2cc,https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18668/PIA18668.jpg
charon,2048,charon-usgs.tif,4a874809e0a33a851cd026b8e4647f5875ed15807e677d413812367509564b00,https://planetarymaps.usgs.gov/mosaic/Charon_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif
'@ | ConvertFrom-Csv

$codec = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
$options = [Drawing.Imaging.EncoderParameters]::new(1)
$options.Param[0] = [Drawing.Imaging.EncoderParameter]::new([Drawing.Imaging.Encoder]::Quality, [long]92)
$edges = [Drawing.Imaging.ImageAttributes]::new()
$edges.SetWrapMode([Drawing.Drawing2D.WrapMode]::TileFlipXY)
try {
    foreach ($map in $maps) {
        $src = Join-Path $cache $map.file
        if ($Fetch -and !(Test-Path -LiteralPath $src)) {
            curl.exe --fail --location --retry 2 --output $src $map.url
            if ($LASTEXITCODE) { throw "Download failed: $src" }
        }
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $src).Hash -ne $map.sha256) {
            throw "Unexpected source for $($map.name). Verify the mosaic before updating its hash."
        }
        $path = Join-Path $output ($map.name + '.jpg')
        $width = [int]$map.width
        $height = [int]($width / 2)
        $image = [Drawing.Image]::FromFile($src)
        try {
            if ([Math]::Abs($image.Width - 2*$image.Height) -gt 2 -or $width -gt $image.Width) {
                throw "Unexpected dimensions: $src"
            }
            if ($image.Width -eq $width -and $map.file.EndsWith('.jpg')) {
                Copy-Item -LiteralPath $src -Destination $path
                continue
            }
            $bitmap = [Drawing.Bitmap]::new($width, $height, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
            $g = [Drawing.Graphics]::FromImage($bitmap)
            try {
                $g.InterpolationMode = 'HighQualityBicubic'
                $g.PixelOffsetMode = 'Half'
                $dest = [Drawing.Rectangle]::new(0, 0, $width, $height)
                $g.DrawImage($image, $dest, 0, 0, $image.Width, $image.Height, [Drawing.GraphicsUnit]::Pixel, $edges)
                $bitmap.Save($path, $codec, $options)
            } finally {
                $g.Dispose()
                $bitmap.Dispose()
            }
        } finally {
            $image.Dispose()
        }
    }
} finally {
    $edges.Dispose()
    $options.Dispose()
}
