param(
    [switch]$UseHttps
)

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "   Iniciando Entorno Local Redeco" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# 1. Liberar puertos locales previos
Write-Host "1. Deteniendo procesos previos en puertos 3000, 8100 y 4200..."
Get-NetTCPConnection -LocalPort 3000, 8100, 4200 -ErrorAction SilentlyContinue | ForEach-Object {
    Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
}

if ($UseHttps) {
    $ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
        $_.IPAddress -match "^192\.168\.|^10\.|^172\.(1[6-9]|2[0-9]|3[0-1])\." -and
        $_.InterfaceAlias -notmatch "vEthernet|WSL|Loopback"
    } | Select-Object -First 1).IPAddress
    if (-not $ip) { $ip = "127.0.0.1" }

    Write-Host "2. Modo HTTPS LAN habilitado ($ip) - Recordá no commitear cambios en environment.ts" -ForegroundColor Yellow
    $envFile = ".\frontend\src\environments\environment.ts"
    (Get-Content $envFile) -replace "(apiUrl\s*:\s*['`"])https?://[^'`"]+", "`$1https://${ip}:3000" | Set-Content $envFile

    $env:ENABLE_LOCAL_HTTPS = "true"
    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Backend'; cd backend; `$env:ENABLE_LOCAL_HTTPS='true'; npm run start:dev`""
    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Frontend'; cd frontend; npm run start:ssl -- --host 0.0.0.0`""
    Write-Host "Backend API : https://${ip}:3000" -ForegroundColor Green
    Write-Host "Frontend App: https://${ip}:8100" -ForegroundColor Green
} else {
    Write-Host "2. Modo HTTP local por defecto (sin mutar environment.ts)." -ForegroundColor Green
    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Backend'; cd backend; npm run start:dev`""
    Start-Process pwsh -ArgumentList "-NoExit -Command `"`$host.ui.RawUI.WindowTitle='Redeco-Frontend'; cd frontend; npm start`""
    Write-Host "Backend API : http://localhost:3000" -ForegroundColor Green
    Write-Host "Frontend App: http://localhost:8100 (o :4200)" -ForegroundColor Green
}

Write-Host "========================================" -ForegroundColor Cyan
