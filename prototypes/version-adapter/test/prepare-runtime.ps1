param(
    [Parameter(Mandatory = $true)][string]$Destination,
    [string]$InstalledDirectory = 'E:\酷狗音乐概念版\MoeKoe Music'
)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath $InstalledDirectory).Path
$exe = Join-Path $source 'MoeKoe Music.exe'
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash -ne '052A101B66C2BA9345C02D46EEC08CA1A0491FB9ABE8E665AB89BDCA7611C05C') { throw 'Unverified runtime executable' }
$parent = (Resolve-Path -LiteralPath (Split-Path -Parent $Destination)).Path
# Reject redirected ancestors, including junctions, before creating anything.
$cursor = Get-Item -LiteralPath $parent -Force
while ($null -ne $cursor) {
    if (($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Destination parent contains a reparse point' }
    $cursor = $cursor.Parent
}
$target = Join-Path $parent (Split-Path -Leaf $Destination)
if (Test-Path -LiteralPath $target) { throw 'Destination already exists; refusing to replace anything' }
if ($target.StartsWith($source + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or $target -eq $source) { throw 'Destination must be outside the installation' }
New-Item -ItemType Directory -Path $target, (Join-Path $target 'resources\app') | Out-Null
Get-ChildItem -LiteralPath $source -File | Where-Object { $_.Name -eq 'MoeKoe Music.exe' -or $_.Extension -in '.dll', '.pak', '.dat', '.bin', '.json' } | Copy-Item -Destination $target
Copy-Item -LiteralPath (Join-Path $source 'locales') -Destination $target -Recurse
Set-Content -LiteralPath (Join-Path $target 'resources\app\package.json') -Encoding utf8 -Value '{"name":"isolated-moekoe-fixture","version":"0.0.1","main":"index.cjs"}'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'mv3-electron.cjs') -Destination (Join-Path $target 'resources\app\index.cjs')
Write-Output "Set MOEKOE_TEST_ELECTRON to $(Join-Path $target 'MoeKoe Music.exe')"
