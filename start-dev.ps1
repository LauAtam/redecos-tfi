param(
    [switch]$UseHttps,
    [int]$ApiPort = 3000,
    [switch]$SkipSupabase
)

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Iniciando Entorno Local Redeco" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# 1. Liberar solo procesos node locales previos en ApiPort, 8100 y 4200 (nunca Docker ni otros servicios)
Write-Host "1. Verificando puertos $ApiPort, 8100 y 4200..."
foreach ($port in @($ApiPort, 8100, 4200)) {
    $connections = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    foreach ($conn in $connections) {
        $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
        if ($null -eq $proc) { continue }
        if ($proc.ProcessName -eq 'node') {
            Write-Host "   Deteniendo proceso node previo (PID $($proc.Id)) en puerto $port..." -ForegroundColor DarkGray
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        } elseif ($port -eq $ApiPort) {
            Write-Host "   ATENCION: el puerto $ApiPort esta ocupado por '$($proc.ProcessName)' (PID $($proc.Id))." -ForegroundColor Yellow
            Write-Host "   Libera el puerto $ApiPort o volve a ejecutar: .\start-dev.ps1 -ApiPort 3001" -ForegroundColor Yellow
            Write-Host "   (Si cambias ApiPort, recorda ajustar apiUrl en frontend/src/environments/environment.ts)" -ForegroundColor Yellow
        }
    }
}

# 2. Asegurar Supabase CLI local (Postgres 17 + Auth GoTrue + Mailpit)
if (-not $SkipSupabase) {
    $supabaseReady = $false
    try {
        $health = Invoke-WebRequest -Uri "http://127.0.0.1:54321/auth/v1/health" -TimeoutSec 3 -UseBasicParsing -ErrorAction Stop
        if ($health.StatusCode -eq 200) { $supabaseReady = $true }
    } catch {
        $supabaseReady = $false
    }

    if (-not $supabaseReady) {
        Write-Host "2. Supabase local no responde en :54321; ejecutando 'supabase start'..." -ForegroundColor Yellow
        supabase start
        if ($LASTEXITCODE -ne 0) {
            Write-Host "   ERROR: no se pudo iniciar Supabase local. Verifica Docker Desktop." -ForegroundColor Red
            exit 1
        }
    } else {
        Write-Host "2. Supabase local ya esta activo en http://127.0.0.1:54321" -ForegroundColor Green
    }
} else {
    Write-Host "2. Omitiendo chequeo de Supabase local (-SkipSupabase)." -ForegroundColor DarkGray
}

# 3. Levantar backend y frontend
if ($UseHttps) {
    $ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
        $_.IPAddress -match "^192\.168\.|^10\.|^172\.(1[6-9]|2[0-9]|3[0-1])\." -and
        $_.InterfaceAlias -notmatch "vEthernet|WSL|Loopback"
    } | Select-Object -First 1).IPAddress
    if (-not $ip) { $ip = "127.0.0.1" }

    Write-Host "3. Modo HTTPS LAN habilitado ($ip) - Recorda no commitear cambios en environment.ts" -ForegroundColor Yellow
    $envFile = ".\frontend\src\environments\environment.ts"
    (Get-Content $envFile) -replace "(apiUrl\s*:\s*['`"])https?://[^'`"]+", "`$1https://${ip}:${ApiPort}" | Set-Content $envFile

    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Backend'; cd backend; `$env:ENABLE_LOCAL_HTTPS='true'; `$env:PORT='$ApiPort'; npm run start:dev`""
    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Frontend'; cd frontend; npm run start:ssl -- --host 0.0.0.0`""
    Write-Host "Backend API     : https://${ip}:${ApiPort}" -ForegroundColor Green
    Write-Host "Frontend App    : https://${ip}:8100" -ForegroundColor Green
} else {
    Write-Host "3. Modo HTTP local por defecto (sin mutar environment.ts)." -ForegroundColor Green
    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Backend'; cd backend; `$env:PORT='$ApiPort'; npm run start:dev`""
    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Frontend'; cd frontend; npm start`""
    Write-Host "Backend API     : http://localhost:${ApiPort}" -ForegroundColor Green
    Write-Host "Frontend App    : http://localhost:8100 (o :4200)" -ForegroundColor Green
}

Write-Host "Supabase Studio : http://127.0.0.1:54323" -ForegroundColor Cyan
Write-Host "Mailpit (Mails) : http://127.0.0.1:54324" -ForegroundColor Cyan
Write-Host "Usuarios seed   : clave 'Redeco123!'" -ForegroundColor DarkCyan
Write-Host "  ADMIN   : test_payer_9001@testuser.com" -ForegroundColor DarkGray
Write-Host "  NODO    : test_payer_8001@testuser.com" -ForegroundColor DarkGray
Write-Host "  CLIENTE : test_payer_1001@testuser.com | test_payer_1002@testuser.com" -ForegroundColor DarkGray
Write-Host "========================================" -ForegroundColor Cyan
