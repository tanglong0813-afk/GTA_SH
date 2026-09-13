[CmdletBinding()]
param()
. (Join-Path $PSScriptRoot 'toolchain.ps1')
$tools = Initialize-ProjectToolchain
$env:TEMP = Join-Path $tools.Root '.cache\tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
Push-Location -LiteralPath $tools.Root
try {
    $testFiles=@(Get-ChildItem -LiteralPath (Join-Path $tools.Root 'tests') -Filter '*.test.ts' | Sort-Object Name | ForEach-Object {$_.FullName})
    & $tools.Node --test --test-isolation=none @testFiles
    if ($LASTEXITCODE -ne 0) { throw 'TypeScript tests failed.' }
    & $tools.VenvPython -m unittest discover -s tests -p 'test_*.py' -v
    if ($LASTEXITCODE -ne 0) { throw 'Map pipeline tests failed.' }
    & $tools.VenvPython (Join-Path $PSScriptRoot 'build_landmarks.py') --self-check
    if ($LASTEXITCODE -ne 0) { throw 'Landmark geometry checks failed.' }
} finally { Pop-Location }
