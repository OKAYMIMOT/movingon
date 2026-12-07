param(
    [string]$DatabaseUrl = $env:DATABASE_URL,
    [string]$OutputDir = "backups"
)

if (-not $DatabaseUrl) {
    $DatabaseUrl = "postgresql://movingon:movingon@localhost:5432/movingon"
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$outFile = Join-Path $OutputDir "movingon_$timestamp.sql"

pg_dump $DatabaseUrl --no-owner --no-acl -f $outFile
if ($LASTEXITCODE -ne 0) {
    Write-Error "pg_dump failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
}
Write-Output "Backup written to $outFile"
