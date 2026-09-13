[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'toolchain.ps1')
$walkwayTools = Initialize-ProjectToolchain
$env:TEMP = Join-Path $walkwayTools.Root '.cache\tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
$sourcePbf = Join-Path $walkwayTools.Root 'data\raw\shanghai.osm.pbf'
$sourceManifest = Join-Path $walkwayTools.Root 'data\raw\shanghai.source.json'
$cityFile = Join-Path $walkwayTools.Root 'public\city\shanghai.json'
$layerOutput = Join-Path $walkwayTools.Root 'public\city\walkways.json'
foreach ($required in @($sourcePbf,$sourceManifest,$cityFile)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw ('Required city source is missing: ' + $required) }
}
& $walkwayTools.VenvPython (Join-Path $PSScriptRoot 'prepare_walkways.py') --input $sourcePbf --source $sourceManifest --city $cityFile --output $layerOutput
if ($LASTEXITCODE -ne 0) { throw 'Walkway generation failed. Existing published layer was preserved.' }
Write-Output 'Verified Huangpu walkways are ready. Refresh the city preview.'
