param(
    [string]$Ref = 'HEAD',
    [string]$OutputDirectory = (Get-Location).Path
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$tempRoot = [IO.Path]::GetTempPath()
$staging = Join-Path $tempRoot ('utelity-package-' + [guid]::NewGuid().ToString('N'))
$extension = Join-Path $staging 'extension'
$sourceZip = Join-Path $staging 'source.zip'

New-Item -Path $staging -ItemType Directory | Out-Null
try {
    $assets = @(
        'manifest.json', 'popup.html', 'popup.css', 'background.js', 'events-api.js', 'popup.js', 'youth-events.js', 'event-translation.js',
        'icons/icon16.png', 'icons/icon32.png', 'icons/icon48.png', 'icons/icon128.png', 'icons/wordmark.png'
    )
    git -C $repo archive --format=zip --output=$sourceZip "${Ref}:extension" -- @assets
    if ($LASTEXITCODE -ne 0) { throw 'Could not export the extension from Git.' }
    [IO.Compression.ZipFile]::ExtractToDirectory($sourceZip, $extension)

    foreach ($module in @('background.js', 'events-api.js', 'popup.js', 'youth-events.js', 'event-translation.js')) {
        $source = Join-Path $extension $module
        $minified = Join-Path $staging $module
        pnpm --dir $staging dlx terser@5.39.0 $source --module --compress --mangle --output $minified
        if ($LASTEXITCODE -ne 0) { throw "Minification failed for $module." }
        node --check $minified
        if ($LASTEXITCODE -ne 0) { throw "Invalid minified module: $module." }
        Copy-Item -LiteralPath $minified -Destination $source -Force
    }

    $manifest = Get-Content -Raw -LiteralPath (Join-Path $extension 'manifest.json') | ConvertFrom-Json
    if ($manifest.version -notmatch '^\d+(\.\d+){1,3}$') { throw 'Invalid manifest version.' }
    $output = Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path "Utelity-$($manifest.version).zip"
    $package = Join-Path $staging 'package.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($extension, $package)
    Copy-Item -LiteralPath $package -Destination $output
    Write-Output $output
} finally {
    $resolved = (Resolve-Path -LiteralPath $staging).Path
    if ((Split-Path -Parent $resolved).TrimEnd('\') -ieq $tempRoot.TrimEnd('\')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
