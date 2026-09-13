[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'toolchain.ps1')
$tools = Initialize-ProjectToolchain
$env:TEMP = Join-Path $tools.Root '.cache\tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
Push-Location -LiteralPath $tools.Root
try {
    & $tools.Node --test --test-isolation=none tests/driving.test.ts
    if ($LASTEXITCODE -ne 0) { throw 'Driving tests failed.' }
    & $tools.VenvPython -m unittest discover -s tests -p 'test_*.py' -v
    if ($LASTEXITCODE -ne 0) { throw 'Map pipeline tests failed.' }
} finally { Pop-Location }
