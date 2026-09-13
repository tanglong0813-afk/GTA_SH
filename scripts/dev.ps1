[CmdletBinding()]
param(
    [string]$BindAddress = '127.0.0.1',
    [ValidateRange(1, 65535)][int]$Port = 5173
)

. (Join-Path $PSScriptRoot 'toolchain.ps1')
$toolchain = Initialize-ProjectToolchain
if (-not (Test-Path -LiteralPath (Join-Path $toolchain.Root 'node_modules') -PathType Container)) {
    throw 'JavaScript dependencies are missing. Follow docs/setup.md to run npm ci.'
}
Push-Location -LiteralPath $toolchain.Root
try {
    & $toolchain.Npm run dev -- --host $BindAddress --port $Port --strictPort
    $result = $LASTEXITCODE
}
finally {
    Pop-Location
}
exit $result
