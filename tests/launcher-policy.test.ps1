[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$policyPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts\launcher-policy.ps1'
if (-not (Test-Path -LiteralPath $policyPath)) { throw 'Launcher policy has not been implemented.' }
. $policyPath

function Assert-Equal($actual, $expected, [string]$label) {
    if ($actual -cne $expected) { throw "${label}: expected <$expected>, got <$actual>" }
}
function Assert-True([bool]$value, [string]$label) {
    if (-not $value) { throw $label }
}
$expectedRoot = 'E:\MyProject\GTA_SH'
$good = [pscustomobject]@{app='gta-shanghai';root='e:/myproject/gta_sh/';version='0.7.1'}
$decision = Resolve-LauncherDecision -Root $expectedRoot -Health $good -PortOccupied $true
Assert-Equal $decision.Action 'reuse' 'Same root health reuses server'
Assert-Equal $decision.Basis 'health' 'Health identity is preferred'
Assert-Equal (Resolve-LauncherDecision -Root $expectedRoot -Health ([pscustomobject]@{app='gta-shanghai';root='E:/MyProject/GTA_SH-other'}) -PortOccupied $true).Action 'conflict' 'Different checkout is not reused'
Assert-Equal (Resolve-LauncherDecision -Root $expectedRoot -Health ([pscustomobject]@{app='other';root=$expectedRoot}) -PortOccupied $true).Action 'conflict' 'Different app is not reused'
Assert-Equal (Resolve-LauncherDecision -Root $expectedRoot -PackageName 'gta-shanghai' -PortOccupied $true).Action 'conflict' 'Package name alone cannot identify checkout'
Assert-Equal (Resolve-LauncherDecision -Root $expectedRoot -PortOccupied $false).Action 'start' 'Free port starts normally'
Assert-Equal (Resolve-LauncherDecision -Root $expectedRoot -Health ([pscustomobject]@{app='gta-shanghai'}) -PortOccupied $true).Action 'conflict' 'Incomplete health is not accepted'

$legacy = '"E:\DevTools\node.exe" "E:\MyProject\GTA_SH\node_modules\vite\bin\vite.js" --host 127.0.0.1 --port 5173 --strictPort'
$oldDecision = Resolve-LauncherDecision -Root $expectedRoot -PackageName 'gta-shanghai' -LegacyCommandLine $legacy -LegacyPidMatches $true -PortOccupied $true
Assert-Equal $oldDecision.Action 'reuse' 'Recorded legacy PID and local Vite path allow reuse'
Assert-Equal $oldDecision.Basis 'legacy-process' 'Legacy basis remains explicit'
Assert-Equal (Resolve-LauncherDecision -Root $expectedRoot -PackageName 'gta-shanghai' -LegacyCommandLine $legacy -LegacyPidMatches $false -PortOccupied $true).Action 'conflict' 'Unrecorded process is not silently reused'
Assert-True (-not (Test-LegacyLauncherCommand -Root $expectedRoot -CommandLine ($legacy -replace 'GTA_SH\\node_modules','GTA_SH-other\node_modules'))) 'Sibling checkout path cannot match prefix'
Assert-True (-not (Test-LegacyLauncherCommand -Root $expectedRoot -CommandLine ($legacy + ' E:\DifferentCity'))) 'Explicit different positional Vite root is not accepted'
Assert-True (-not (Test-LegacyLauncherCommand -Root $expectedRoot -CommandLine ($legacy + ' --config E:\other\vite.config.ts'))) 'Alternate configuration cannot impersonate checkout'

Assert-Equal (Get-LauncherUrl -BindAddress '127.0.0.1' -Port 5173) 'http://127.0.0.1:5173/' 'Loopback URL'
Assert-Equal (Get-LauncherUrl -BindAddress '0.0.0.0' -Port 5174) 'http://127.0.0.1:5174/' 'Wildcard opens reachable loopback'
Assert-Equal (Get-LauncherUrl -BindAddress '::1' -Port 5175) 'http://[::1]:5175/' 'IPv6 URL is bracketed'
$originalPort=5178; $originalAddress='localhost'
$normalArgs = @(Get-LauncherArguments -BindAddress $originalAddress -Port $originalPort)
$quietArgs = @(Get-LauncherArguments -BindAddress $originalAddress -Port $originalPort -NoBrowser)
Assert-Equal ($normalArgs -join '|') 'run|dev|--|--host|localhost|--port|5178|--strictPort|--open' 'Normal launch opens requested origin'
Assert-Equal ($quietArgs -join '|') 'run|dev|--|--host|localhost|--port|5178|--strictPort' 'NoBrowser does not launch browser'
Assert-Equal $originalPort 5178 'Port remains unchanged'
Assert-Equal $originalAddress 'localhost' 'Address remains unchanged'
Write-Output 'Launcher policy: 20 checks passed.'
