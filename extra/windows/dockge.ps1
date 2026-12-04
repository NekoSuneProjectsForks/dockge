<#
.SYNOPSIS
    Install (first run) and start Dockge natively on Windows.

.DESCRIPTION
    Requirements:
      - Windows 10/11 or Windows Server 2022+ (x64 or ARM64)
      - Node.js 22.14+ (https://nodejs.org)
      - Docker Desktop (Linux containers), or Docker Engine inside a WSL2 distro
        (then choose "Windows WSL2 docker" in Settings > General after first login)

    Run from the repository folder:
        powershell -ExecutionPolicy Bypass -File .\extra\windows\dockge.ps1
        powershell -ExecutionPolicy Bypass -File .\extra\windows\dockge.ps1 -StacksDir D:\stacks -Port 5001

.PARAMETER StacksDir
    Where stacks are stored. Default: .\stacks in the repository folder.

.PARAMETER Port
    Web UI port. Default: 5001.

.PARAMETER Rebuild
    Reinstall dependencies and rebuild the frontend (use after git pull).
#>
param(
    [string]$StacksDir = "",
    [int]$Port = 5001,
    [switch]$Rebuild
)

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $Root

function Fail($msg) {
    Write-Host "ERROR: $msg" -ForegroundColor Red
    exit 1
}

# --- Node.js ---
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail "Node.js was not found. Install Node.js 22 LTS from https://nodejs.org and reopen PowerShell." }
$nodeVersion = [version]((node --version).TrimStart("v"))
if ($nodeVersion -lt [version]"22.14.0") { Fail "Node.js $nodeVersion found, Dockge needs 22.14 or newer." }

# --- Docker ---
$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($docker) {
    docker version --format "Docker server {{.Server.Version}} ({{.Server.Os}}/{{.Server.Arch}})" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "WARNING: docker CLI found but the daemon is not reachable. Start Docker Desktop." -ForegroundColor Yellow
    } else {
        $os = docker version --format "{{.Server.Os}}" 2>$null
        if ($os -eq "windows") {
            Write-Host "WARNING: Docker Desktop is in Windows-containers mode. Switch to Linux containers for normal stacks." -ForegroundColor Yellow
        }
    }
} else {
    $wsl = Get-Command wsl.exe -ErrorAction SilentlyContinue
    if ($wsl) {
        Write-Host "docker.exe not found on Windows. If Docker runs inside WSL2, set 'Docker Runtime Mode' to 'Windows WSL2 docker' in Settings > General after logging in." -ForegroundColor Yellow
    } else {
        Fail "Neither Docker Desktop nor WSL was found. Install Docker Desktop: https://docs.docker.com/desktop/setup/install/windows-install/"
    }
}

# --- Dependencies & frontend ---
if ($Rebuild -or -not (Test-Path "node_modules")) {
    Write-Host "Installing dependencies (npm ci)..."
    npm ci --no-fund --no-audit
    if ($LASTEXITCODE -ne 0) {
        Fail "npm ci failed. If node-pty could not be built, install 'Visual Studio Build Tools' with the 'Desktop development with C++' workload and run again with -Rebuild."
    }
}
if ($Rebuild -or -not (Test-Path "frontend-dist\index.html")) {
    Write-Host "Building frontend..."
    npm run build:frontend
    if ($LASTEXITCODE -ne 0) { Fail "Frontend build failed." }
}

# --- Start ---
if ($StacksDir) {
    New-Item -ItemType Directory -Force -Path $StacksDir | Out-Null
    $env:DOCKGE_STACKS_DIR = (Resolve-Path $StacksDir).Path
} else {
    New-Item -ItemType Directory -Force -Path "stacks" | Out-Null
}
$env:DOCKGE_PORT = "$Port"

Write-Host ""
Write-Host "Starting Dockge on http://localhost:$Port  (Ctrl+C to stop)" -ForegroundColor Green
npx tsx ./backend/index.ts --port $Port
