[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'toolchain.ps1')
$tools=Initialize-ProjectToolchain
$candidate=Join-Path $tools.Root ('artifacts\landmark-builds\'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $candidate -Force | Out-Null
& $tools.Blender --background --factory-startup --python-exit-code 1 --python (Join-Path $PSScriptRoot 'build_landmarks.py') -- --output-dir $candidate
if($LASTEXITCODE -ne 0){throw 'Landmark generation failed; the published release is unchanged.'}
& $tools.VenvPython (Join-Path $PSScriptRoot 'make_landmark_manifest.py') --specs (Join-Path $tools.Root 'data\landmarks\specs.json') --assets (Join-Path $candidate 'assets.json') --city (Join-Path $tools.Root 'public\city\shanghai.json') --output (Join-Path $candidate 'manifest.json')
if($LASTEXITCODE -ne 0){throw 'Landmark validation failed; the published release is unchanged.'}
& $tools.VenvPython (Join-Path $PSScriptRoot 'publish_landmarks.py') --candidate $candidate --destination (Join-Path $tools.Root 'public\landmarks')
if($LASTEXITCODE -ne 0){throw 'Landmark publication failed.'}
