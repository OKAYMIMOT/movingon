param(
    [Parameter(Mandatory = $true)]
    [string]$BackupFile,
    [string]$DatabaseUrl = $env:DATABASE_URL
)

if (-not (Test-Path $BackupFile)) {
    Write-Error "Backup file not found: $BackupFile"
    exit 1
}

if (-not $DatabaseUrl) {
    $DatabaseUrl = "postgresql://movingon:movingon@localhost:5432/movingon"
}

psql $DatabaseUrl -f $BackupFile
if ($LASTEXITCODE -ne 0) {
    Write-Error "psql restore failed with exit code $LASTEXITCODE"
    exit $LASTEXITCODE
}
Write-Output "Restored database from $BackupFile"
