[CmdletBinding()]
param(
    [switch]$LaunchBlender,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$BlenderArguments
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Initialize-ProjectToolchain {
    $projectRoot = Split-Path -Parent $PSScriptRoot
    $configPath = Join-Path $projectRoot '.local\toolchain.json'
    if (-not (Test-Path -LiteralPath $configPath -PathType Leaf)) {
        throw "Missing toolchain configuration: $configPath. See docs/setup.md."
    }
    $config = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($config.schemaVersion -ne 1) {
        throw 'Unsupported toolchain schemaVersion; expected 1.'
    }
    foreach ($key in @('node', 'npm', 'python', 'blender', 'playwrightBrowsers')) {
        $value = [string]$config.$key
        if ([string]::IsNullOrWhiteSpace($value) -or -not [IO.Path]::IsPathRooted($value)) {
            throw "toolchain.json must contain an absolute path for: $key"
        }
        if ($key -ne 'playwrightBrowsers' -and -not (Test-Path -LiteralPath $value -PathType Leaf)) {
            throw "Tool is missing: $key ($value)"
        }
    }
    $nodeDirectory = Split-Path -Parent $config.node
    $env:PATH = "$nodeDirectory;$env:PATH"
    $env:NPM_CONFIG_CACHE = Join-Path $projectRoot '.cache\npm'
    $env:PIP_CACHE_DIR = Join-Path $projectRoot '.cache\pip'
    $env:PLAYWRIGHT_BROWSERS_PATH = [string]$config.playwrightBrowsers
    $env:PYTHONUTF8 = '1'
    foreach ($cache in @($env:NPM_CONFIG_CACHE, $env:PIP_CACHE_DIR)) {
        New-Item -ItemType Directory -Path $cache -Force | Out-Null
    }
    [pscustomobject]@{
        Root = $projectRoot
        Node = [string]$config.node
        Npm = [string]$config.npm
        Python = [string]$config.python
        VenvPython = Join-Path $projectRoot '.venv\Scripts\python.exe'
        Blender = [string]$config.blender
        PlaywrightBrowsers = [string]$config.playwrightBrowsers
    }
}

if ($LaunchBlender) {
    $toolchain = Initialize-ProjectToolchain
    & $toolchain.Blender @BlenderArguments
    exit $LASTEXITCODE
}
