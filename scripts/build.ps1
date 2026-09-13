[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'toolchain.ps1')
$toolchain = Initialize-ProjectToolchain
Push-Location -LiteralPath $toolchain.Root
try {
    & $toolchain.Npm run build
    $result = $LASTEXITCODE
}
finally {
    Pop-Location
}
exit $result
