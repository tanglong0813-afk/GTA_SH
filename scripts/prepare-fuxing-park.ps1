[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'toolchain.ps1')
$parkTools=Initialize-ProjectToolchain
$env:TEMP=Join-Path $parkTools.Root '.cache\tmp'
$env:TMP=$env:TEMP
New-Item -ItemType Directory -Path $env:TEMP -Force|Out-Null
& $parkTools.VenvPython (Join-Path $PSScriptRoot 'prepare_fuxing_park.py') --input (Join-Path $parkTools.Root 'data\raw\shanghai.osm.pbf') --source (Join-Path $parkTools.Root 'data\raw\shanghai.source.json') --city (Join-Path $parkTools.Root 'public\city\shanghai.json') --output (Join-Path $parkTools.Root 'public\city\fuxing-park.json')
if($LASTEXITCODE -ne 0){throw 'Fuxing Park preparation failed; previous output was preserved.'}
Write-Output 'Fuxing Park is ready. Refresh the city preview.'
