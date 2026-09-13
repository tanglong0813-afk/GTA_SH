[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'toolchain.ps1')
$tools = Initialize-ProjectToolchain
$env:TEMP = Join-Path $tools.Root '.cache\tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
$inputFile = Join-Path $tools.Root 'data\raw\shanghai.osm.pbf'
$sourceFile = Join-Path $tools.Root 'data\raw\shanghai.source.json'
$outputFile = Join-Path $tools.Root 'public\city\shanghai.json'
$candidateDirectory = Join-Path $tools.Root 'artifacts\city-foundation'
New-Item -ItemType Directory -Path $candidateDirectory -Force | Out-Null
$candidateFile = Join-Path $candidateDirectory ('shanghai-' + [Guid]::NewGuid().ToString('N') + '.candidate.json')
if (-not (Test-Path -LiteralPath $inputFile) -and -not (Test-Path -LiteralPath $sourceFile)) {
    Write-Host 'Downloading the fixed Shanghai OSM snapshot and verifying the publisher checksum...'
    & $tools.VenvPython (Join-Path $PSScriptRoot 'download_shanghai.py') --url 'https://download.geofabrik.de/asia/china/shanghai-260911.osm.pbf' --output $inputFile --source $sourceFile
    if ($LASTEXITCODE -ne 0) { throw 'OSM download failed; existing city output was preserved.' }
}
if (-not (Test-Path -LiteralPath $inputFile) -or -not (Test-Path -LiteralPath $sourceFile)) {
    throw 'Raw OSM extract and its source manifest must both exist. Inspect data/raw before downloading again.'
}
Write-Host 'Preparing real Shanghai roads, buildings and water polygons...'
& $tools.VenvPython (Join-Path $PSScriptRoot 'prepare_shanghai.py') --input $inputFile --source $sourceFile --output $candidateFile
if ($LASTEXITCODE -ne 0) { throw 'City data generation failed.' }
Write-Host 'Checking geometry, triangulation, height provenance and the starting road...'
& $tools.VenvPython (Join-Path $PSScriptRoot 'check_city_data.py') --input $candidateFile --report (Join-Path $tools.Root 'artifacts\city-foundation\data-verification.json')
if ($LASTEXITCODE -ne 0) { throw 'City data did not pass validation.' }
New-Item -ItemType Directory -Path (Split-Path -Parent $outputFile) -Force | Out-Null
if (Test-Path -LiteralPath $outputFile) {
    $backupFile = Join-Path $candidateDirectory ('previous-city-' + [Guid]::NewGuid().ToString('N') + '.json')
    [IO.File]::Replace($candidateFile, $outputFile, $backupFile)
} else {
    [IO.File]::Move($candidateFile, $outputFile)
}
Write-Host 'Shanghai city data is ready. Run start.cmd to explore the whitebox.'
