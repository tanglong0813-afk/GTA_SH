[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'toolchain.ps1')
$toolchain = Initialize-ProjectToolchain

Write-Host 'Checking Node.js 24...'
& $toolchain.Node -e "if (Number(process.versions.node.split('.')[0]) !== 24) { console.error('Expected Node.js 24, got ' + process.versions.node); process.exit(1); } console.log('Node.js ' + process.versions.node);"
if ($LASTEXITCODE -ne 0) { throw 'Node.js version check failed.' }

if (-not (Test-Path -LiteralPath $toolchain.VenvPython -PathType Leaf)) {
    throw "Project virtual environment is missing: $($toolchain.VenvPython). See docs/setup.md."
}
Write-Host 'Checking Python 3.13 and GIS dependencies in the project virtual environment...'
& $toolchain.VenvPython (Join-Path $PSScriptRoot 'check-python.py') --expected-python $toolchain.VenvPython
if ($LASTEXITCODE -ne 0) { throw 'Python / GIS environment check failed.' }

Write-Host 'Checking Blender 5.2 and a temporary scene exported to GLB...'
& $toolchain.Blender --background --factory-startup --python-exit-code 1 --python (Join-Path $PSScriptRoot 'check-blender.py') -- --output-root $toolchain.Root
if ($LASTEXITCODE -ne 0) { throw 'Blender / GLB export check failed.' }

Write-Host 'Environment checks passed. Shanghai real-world assets have not been imported by these checks.'
