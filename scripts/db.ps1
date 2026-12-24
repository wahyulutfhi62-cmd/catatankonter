param(
  [Parameter(Position = 0)]
  [ValidateSet('start', 'stop', 'status', 'restart')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'

# Lokasi instalasi portabel PostgreSQL. Dapat dioverride lewat environment variable.
$pgHome = if ($env:PGSQL_HOME) { $env:PGSQL_HOME } else { Join-Path $env:USERPROFILE 'pgsql' }
$pgData = if ($env:PGDATA_DIR) { $env:PGDATA_DIR } else { Join-Path $env:USERPROFILE 'pgsql-data' }
$pgCtl = Join-Path $pgHome 'bin\pg_ctl.exe'
$psql = Join-Path $pgHome 'bin\psql.exe'

if (-not (Test-Path $pgCtl)) {
  Write-Error "PostgreSQL tidak ditemukan di $pgHome. Set PGSQL_HOME ke folder instalasi PostgreSQL."
}
if (-not (Test-Path (Join-Path $pgData 'PG_VERSION'))) {
  Write-Error "Cluster data tidak ditemukan di $pgData. Set PGDATA_DIR ke folder data PostgreSQL."
}

switch ($Action) {
  'start' {
    & $pgCtl -D $pgData status *> $null
    if ($LASTEXITCODE -eq 0) {
      Write-Output 'PostgreSQL sudah berjalan.'
    } else {
      & $pgCtl -D $pgData -l (Join-Path $pgData 'postgres.log') -o '"-p 5432"' start
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
  }
  'stop' {
    & $pgCtl -D $pgData stop -m fast
  }
  'restart' {
    & $pgCtl -D $pgData restart -m fast -l (Join-Path $pgData 'postgres.log') -o '"-p 5432"'
  }
  'status' {
    & $pgCtl -D $pgData status
  }
}
