<#
.SYNOPSIS
Rebuilds a StockRoom MySQL database cleanly from scratch:
schema -> triggers -> procedures -> views -> indexes -> security -> seed -> migrations (001, 002, 003, 005, 004 app grants).

.PARAMETER Database
Target MySQL schema name (default: stockroom_ims_test).

.PARAMETER ConfirmReset
Required switch to drop and recreate the target database. Prevents accidental resets.
#>
param(
    [string]$Database = "stockroom_ims_test",
    [switch]$ConfirmReset
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $RepoRoot ".env"
$MysqlExe = "D:\SQL_files\bin\mysql.exe"

if (-not (Test-Path $EnvFile)) {
    throw "Missing $EnvFile. Copy .env.example to .env and configure DB_PASSWORD first."
}
if ($Database -notmatch '^[A-Za-z0-9_]+$') {
    throw "Invalid database name: $Database"
}
if (-not $ConfirmReset) {
    throw "Refusing to drop '$Database' without -ConfirmReset."
}

# Read DB credentials from .env without printing them
$cfg = @{}
Get-Content $EnvFile | ForEach-Object {
    if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)\s*$') {
        $cfg[$matches[1]] = $matches[2].Trim()
    }
}

$DbHost = if ($cfg["DB_HOST"]) { $cfg["DB_HOST"] } else { "127.0.0.1" }
$DbPort = if ($cfg["DB_PORT"]) { $cfg["DB_PORT"] } else { "3306" }
$DbUser = if ($cfg["TEST_ADMIN_USER"]) { $cfg["TEST_ADMIN_USER"] } else { throw "Missing TEST_ADMIN_USER in .env (do not use stockroom_app for schema rebuilds)." }
$DbPass = if ($cfg["TEST_ADMIN_PASSWORD"]) { $cfg["TEST_ADMIN_PASSWORD"] } else { throw "Missing TEST_ADMIN_PASSWORD in .env." }
$env:MYSQL_PWD = $DbPass

try {
    & $MysqlExe --default-character-set=utf8mb4 -h $DbHost -P $DbPort -u $DbUser -e "DROP DATABASE IF EXISTS ``$Database``; CREATE DATABASE ``$Database`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
    if ($LASTEXITCODE -ne 0) { throw "Failed to recreate database $Database" }

    $Scripts = @(
        "database\schema.sql",
        "database\triggers.sql",
        "database\procedures.sql",
        "database\views.sql",
        "database\indexes.sql",
        "database\security.sql",
        "database\seed.sql",
        "database\migrations\001_adbms_enhancements.sql",
        "database\migrations\002_user_approval.sql",
        "database\migrations\003_customer_portal.sql",
        "database\migrations\005_safe_admin_onboarding.sql"
    )

    foreach ($rel in $Scripts) {
        $full = Join-Path $RepoRoot $rel
        Write-Host "Applying $rel to $Database..."
        $sql = Get-Content -Raw -Encoding UTF8 $full
        if ($Database -ne "stockroom_ims") {
            # Redirect hardcoded schema references without modifying original SQL files
            $sql = $sql -replace '\bstockroom_ims\b', $Database
        }
        $sql | & $MysqlExe --default-character-set=utf8mb4 -h $DbHost -P $DbPort -u $DbUser
        if ($LASTEXITCODE -ne 0) { throw "SQL script failed: $rel" }
    }

    # Apply 004_app_db_user.sql after 005 so all procedures (including setup_first_admin) exist for GRANTs.
    # Uses CREATE USER IF NOT EXISTS with a placeholder/random password only if stockroom_app does not exist yet.
    $AppUser = if ($cfg["APP_DB_USER"]) { $cfg["APP_DB_USER"] } else { "stockroom_app" }
    $TempInitPw = [Guid]::NewGuid().ToString("N") + "Aa1!"
    $Sql004 = Get-Content -Raw -Encoding UTF8 (Join-Path $RepoRoot "database\migrations\004_app_db_user.sql")
    if ($Database -ne "stockroom_ims") {
        $Sql004 = $Sql004 -replace '\bstockroom_ims\b', $Database
    }
    $Sql004 = $Sql004 -replace '\{\{DB_USER\}\}', $AppUser -replace '\{\{DB_PASSWORD\}\}', $TempInitPw
    Write-Host "Applying database\migrations\004_app_db_user.sql ($AppUser grants) to $Database..."
    $Sql004 | & $MysqlExe --default-character-set=utf8mb4 -h $DbHost -P $DbPort -u $DbUser
    if ($LASTEXITCODE -ne 0) { throw "SQL script failed: database\migrations\004_app_db_user.sql" }

    & $MysqlExe --default-character-set=utf8mb4 -h $DbHost -P $DbPort -u $DbUser -e "SET GLOBAL event_scheduler = ON;" | Out-Null
    Write-Host "Rebuilt '$Database' successfully."
}
finally {
    Remove-Item Env:\MYSQL_PWD -ErrorAction SilentlyContinue
}
