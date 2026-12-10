$ErrorActionPreference = "Stop"
$version = "0.14.1"
$sha256 = "07c256185d6ee3652e09fa55c0b673e2624b565e02c4b9091c79ca7d2f24ef51"
$entryName = "wintun/bin/amd64/wintun.dll"
$out = Join-Path $PSScriptRoot "installer\tmp"
New-Item -ItemType Directory -Force $out | Out-Null
$zip = Join-Path $out "wintun.zip"
Invoke-WebRequest "https://www.wintun.net/builds/wintun-$version.zip" -OutFile $zip
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ine $sha256) {
    Remove-Item $zip
    throw "wintun archive checksum mismatch"
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    $entry = $archive.GetEntry($entryName)
    if (-not $entry) { throw "wintun archive is missing $entryName" }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $out "wintun.dll"), $true)
} finally {
    $archive.Dispose()
}
Remove-Item $zip
