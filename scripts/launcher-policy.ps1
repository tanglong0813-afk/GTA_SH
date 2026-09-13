# Pure launch decisions shared with Windows PowerShell 5.1 regression checks.
function Get-LauncherProperty($Value, [string]$Name) {
    if ($null -eq $Value) { return $null }
    if ($Value -is [System.Collections.IDictionary]) { return $Value[$Name] }
    $property = $Value.PSObject.Properties[$Name]
    if ($null -ne $property) { return $property.Value }
    return $null
}

function Get-NormalizedLauncherRoot([string]$Value) {
    if ([string]::IsNullOrWhiteSpace($Value) -or -not [IO.Path]::IsPathRooted($Value)) { return $null }
    try { return [IO.Path]::GetFullPath($Value).TrimEnd([char[]]'\/').Replace('\', '/').ToLowerInvariant() }
    catch { return $null }
}

function Test-LegacyLauncherCommand([string]$Root, [string]$CommandLine) {
    if ([string]::IsNullOrWhiteSpace($CommandLine)) { return $false }
    $expected = (Get-NormalizedLauncherRoot $Root) + '/node_modules/vite/bin/vite.js'
    $tokens = @([regex]::Matches($CommandLine, '"[^"]*"|''[^'']*''|\S+') | ForEach-Object { $_.Value.Trim([char[]]'"''') })
    $viteIndex = -1
    for ($index = 0; $index -lt $tokens.Count; $index++) {
        if ($tokens[$index].Replace('\', '/').ToLowerInvariant() -eq $expected) { $viteIndex = $index; break }
    }
    if ($viteIndex -lt 0) { return $false }
    # Only the original launcher's known arguments are accepted. In particular,
    # reject a different positional root, --config, or another command suffix.
    for ($index = $viteIndex + 1; $index -lt $tokens.Count; $index++) {
        if ($tokens[$index] -in @('--strictPort', '--open')) { continue }
        if ($tokens[$index] -in @('--host', '--port')) {
            $index++
            if ($index -ge $tokens.Count -or $tokens[$index].StartsWith('-')) { return $false }
            continue
        }
        return $false
    }
    return $true
}

function Resolve-LauncherDecision {
    param([string]$Root, $Health = $null, [string]$PackageName = '', [string]$LegacyCommandLine = '',
          [bool]$LegacyPidMatches = $false, [bool]$PortOccupied = $false)
    if ($null -ne $Health) {
        $app = Get-LauncherProperty $Health 'app'
        $serverRoot = Get-LauncherProperty $Health 'root'
        $expected = Get-NormalizedLauncherRoot $Root
        if ($app -eq 'gta-shanghai' -and $serverRoot -is [string] -and $expected -and
                (Get-NormalizedLauncherRoot $serverRoot) -eq $expected) {
            return [pscustomobject]@{ Action = 'reuse'; Basis = 'health' }
        }
        return [pscustomobject]@{ Action = 'conflict'; Basis = 'different-health-identity' }
    }
    if ($PackageName -eq 'gta-shanghai' -and $LegacyPidMatches -and
            (Test-LegacyLauncherCommand -Root $Root -CommandLine $LegacyCommandLine)) {
        return [pscustomobject]@{ Action = 'reuse'; Basis = 'legacy-process' }
    }
    if ($PortOccupied -or $PackageName) { return [pscustomobject]@{ Action = 'conflict'; Basis = 'occupied-unverified' } }
    return [pscustomobject]@{ Action = 'start'; Basis = 'available' }
}

function Get-LauncherUrl([string]$BindAddress, [int]$Port) {
    $browserAddress = $BindAddress.Trim('[', ']')
    if ($browserAddress -eq '0.0.0.0') { $browserAddress = '127.0.0.1' }
    if ($browserAddress -eq '::') { $browserAddress = '::1' }
    if ($browserAddress.Contains(':')) { $browserAddress = '[' + $browserAddress + ']' }
    return 'http://' + $browserAddress + ':' + $Port + '/'
}

function Get-LauncherArguments([string]$BindAddress, [int]$Port, [switch]$NoBrowser) {
    $arguments = @('run', 'dev', '--', '--host', $BindAddress, '--port', [string]$Port, '--strictPort')
    if (-not $NoBrowser) { $arguments += '--open' }
    return $arguments
}
