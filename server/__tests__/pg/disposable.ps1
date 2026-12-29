# Run from server/ in a separate pwsh process. This gate never accepts a URL
# or an existing data directory. The PG tests own all records in this cluster.
param([string]$Bin = 'C:\Program Files\PostgreSQL\18\bin')
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ((Resolve-Path .).Path -ne (Resolve-Path "$PSScriptRoot/../..").Path) { throw 'Run from server/' }
$id = [guid]::NewGuid().ToString('N')
$name = "kc_test_$id"
$dir = (New-Item -ItemType Directory -Path ".\node_modules\.cache\$name").FullName
$data = Join-Path $dir 'data'
$started = $false
try {
    $env:PGUSER = $name
    $env:PGPASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    $env:PGHOST = '127.0.0.1'
    $env:PGPORT = [string](Get-Random -Minimum 49152 -Maximum 65535)
    $env:PGDATABASE = 'postgres'
    $env:PGCONNECT_TIMEOUT = '4'
    $env:PGSERVICE = $null
    $env:PGHOSTADDR = '127.0.0.1'
    $env:PGOPTIONS = $null
    $env:NODE_ENV = 'test'
    $env:JWT_SECRET = [guid]::NewGuid().ToString('N')
    $env:BETTER_AUTH_SECRET = [guid]::NewGuid().ToString('N')
    $env:BETTER_AUTH_URL = 'http://127.0.0.1:5000'
    $env:FRONTEND_URL = 'https://storefront.test'
    $env:REDIS_URL = ''
    $env:RESEND_API_KEY = ''
    $env:GMAIL_USER = ''
    $env:GMAIL_APP_PASSWORD = ''
    $env:DATABASE_URL = "postgresql://${name}:$env:PGPASSWORD@127.0.0.1:$env:PGPORT/${name}?connection_limit=5"
    $env:DATABASE_URL_UNPOOLED = $env:DATABASE_URL

    # Offline pre-exchange Prisma schema from this branch. No legacy migration
    # scripts, resets, db push, production URLs or seed commands are needed.
    git cat-file blob 6d14a53b8c60ca86177fc2dfbac51650c4dfa654 | Set-Content "$dir\baseline.prisma" -Encoding utf8NoBOM
    & '.\node_modules\.bin\prisma.cmd' migrate diff --from-empty --to-schema-datamodel "$dir\baseline.prisma" --script --output "$dir\baseline.sql"
    $files = @("$dir\baseline.sql",
        'prisma/migrations/20261229180000_live_inventory_exchange/migration.sql',
        'prisma/migrations/20261229200000_inventory_lifecycle/migration.sql',
        'prisma/migrations/20261229220000_inventory_integrity/migration.sql',
        'prisma/migrations/20261230090000_supplier_continuity/migration.sql')
    if (Select-String -Path $files -Pattern '^\s*(DROP|TRUNCATE|DELETE\s+FROM)\b|ALTER\s+TABLE\b.*\bDROP\b') {
        throw 'Only additive fixture DDL is permitted'
    }
    Set-Content "$dir\init.pw" -Value $env:PGPASSWORD -Encoding ascii
    & "$Bin\initdb.exe" -D $data -U $name -A scram-sha-256 "--pwfile=$dir\init.pw" --no-locale -E UTF8 --no-sync
    Remove-Item -LiteralPath "$dir\init.pw"
    & "$Bin\pg_ctl.exe" -D $data -l "$dir\server.log" -o "-h 127.0.0.1 -p $env:PGPORT -c shared_buffers=16MB -c max_connections=25 -c work_mem=1MB" -w start
    $started = $true
    $pidFile = Get-Content "$data\postmaster.pid"
    if ($pidFile[3] -ne $env:PGPORT -or $pidFile[5] -ne '127.0.0.1') { throw 'Unexpected listener' }
    & "$Bin\createdb.exe" $name
    $env:PGDATABASE = $name
    $identity = & "$Bin\psql.exe" -XAtw -v ON_ERROR_STOP=1 -c "SELECT current_database(),current_user,inet_server_addr(),inet_server_port(),current_setting('data_directory')"
    if ($identity.Replace('\','/') -ne "${name}|${name}|127.0.0.1|$env:PGPORT|$($data.Replace('\','/'))") {
        throw 'Disposable cluster identity mismatch'
    }
    Write-Host "Verified isolated cluster: $identity"
    foreach ($file in $files) {
        & "$Bin\psql.exe" -Xqw -v ON_ERROR_STOP=1 -f $file
    }
    npm run test:pg
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
} finally {
    if ($started) { & "$Bin\pg_ctl.exe" -D $data -m fast -w stop }
    if (!(Test-Path "$data\postmaster.pid") -and (Split-Path $dir -Leaf) -eq $name) {
        Remove-Item -LiteralPath $dir -Recurse -Force
    }
}
