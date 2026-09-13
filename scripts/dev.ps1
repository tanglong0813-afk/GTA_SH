[CmdletBinding()]
param(
    [ValidatePattern('^[A-Za-z0-9_.:\[\]-]+$')][string]$BindAddress = '127.0.0.1',
    [ValidateRange(1, 65535)][int]$Port = 5173,
    [switch]$NoBrowser
)

# Capture caller options before dot-sourcing another script with a param block.
$launchAddress = $BindAddress
$launchPort = $Port
$launchNoBrowser = $NoBrowser.IsPresent
$launchResult = 1
try {
    . (Join-Path $PSScriptRoot 'toolchain.ps1')
    . (Join-Path $PSScriptRoot 'launcher-policy.ps1')
    $launchToolchain = Initialize-ProjectToolchain
    $launchUrl = Get-LauncherUrl -BindAddress $launchAddress -Port $launchPort

    function Read-LauncherJson([string]$Url) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 2 -Headers @{Accept='application/json';'Cache-Control'='no-cache'}
            if ($response.StatusCode -eq 200) {
                # JSON is UTF-8. Windows PowerShell 5.1 otherwise guesses a
                # legacy code page when a server omits charset in its header.
                $json = [Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray()).TrimStart([char]0xFEFF)
                return ($json | ConvertFrom-Json)
            }
        } catch { }
        return $null
    }

    function Test-LauncherConnection([string]$Address, [int]$ConnectionPort) {
        $client = New-Object Net.Sockets.TcpClient
        try {
            $pending = $client.BeginConnect($Address, $ConnectionPort, $null, $null)
            if (-not $pending.AsyncWaitHandle.WaitOne(600)) { return $false }
            $client.EndConnect($pending)
            return $true
        } catch { return $false }
        finally { $client.Close() }
    }

    $launchUri = [Uri]$launchUrl
    $occupied = Test-LauncherConnection -Address $launchUri.DnsSafeHost -ConnectionPort $launchPort
    $health = $null
    $packageName = ''
    $legacyCommand = ''
    $legacyPidMatches = $false
    if ($occupied) {
        $health = Read-LauncherJson ($launchUrl + '__gta_sh_health')
        if ($null -eq $health) {
            $package = Read-LauncherJson ($launchUrl + 'package.json')
            $packageName = [string](Get-LauncherProperty $package 'name')
            # Compatibility with the recorded v0.5-v0.7 background server. A
            # same-name package alone never authorizes another checkout's URL.
            $legacyPidFile = Join-Path $launchToolchain.Root '.local\v05-dev.pid'
            if ($packageName -eq 'gta-shanghai' -and $launchPort -eq 5173 -and
                    $launchAddress -in @('127.0.0.1', 'localhost') -and (Test-Path -LiteralPath $legacyPidFile)) {
                try {
                    $recordedPid = [int](Get-Content -LiteralPath $legacyPidFile -Raw).Trim()
                    $listeners = & "$env:SystemRoot\System32\netstat.exe" -ano -p tcp
                    $ownsPort = @($listeners | Where-Object { $_ -match ('^\s*TCP\s+\S+:' + $launchPort + '\s+\S+\s+LISTENING\s+' + $recordedPid + '\s*$') }).Count -gt 0
                    if ($ownsPort) {
                        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $recordedPid" -ErrorAction Stop
                        $legacyCommand = [string]$process.CommandLine
                        $legacyPidMatches = $true
                    }
                } catch { $legacyPidMatches = $false }
            }
        }
    }
    $decision = Resolve-LauncherDecision -Root $launchToolchain.Root -Health $health -PackageName $packageName -LegacyCommandLine $legacyCommand -LegacyPidMatches $legacyPidMatches -PortOccupied $occupied
    if ($decision.Action -eq 'reuse') {
        if ($decision.Basis -eq 'legacy-process') {
            Write-Warning 'Reusing the recorded legacy server after checking its project Vite path and listening PID; its health endpoint is not available yet.'
        }
        Write-Host "Shanghai is already running: $launchUrl"
        if (-not $launchNoBrowser) {
            try { Start-Process -FilePath $launchUrl | Out-Null }
            catch { Write-Warning "Could not open the browser. Open $launchUrl manually." }
        }
        $launchResult = 0
    } elseif ($decision.Action -eq 'conflict') {
        throw "Port $launchPort is occupied by another or unverified service. No process was stopped. Close that service yourself, or run start.cmd -Port 5174. A different port uses separate browser save storage."
    } else {
        if (-not (Test-Path -LiteralPath (Join-Path $launchToolchain.Root 'node_modules') -PathType Container)) {
            throw 'JavaScript dependencies are missing. Follow docs/setup.md to run npm ci.'
        }
        $launchArguments = @(Get-LauncherArguments -BindAddress $launchAddress -Port $launchPort -NoBrowser:$launchNoBrowser)
        Write-Host "Starting Shanghai at $launchUrl"
        Push-Location -LiteralPath $launchToolchain.Root
        try {
            & $launchToolchain.Npm @launchArguments
            $launchResult = $LASTEXITCODE
        } finally { Pop-Location }
    }
} catch {
    [Console]::Error.WriteLine('Shanghai launcher: ' + $_.Exception.Message)
    $launchResult = 1
}
exit $launchResult
