<#
.SYNOPSIS
  Encrypted, verified logical backup of a hosted Supabase Postgres database, plus an isolated local restore test.
  Procedure and prerequisites: docs/operations/PRODUCTION_BACKUP_RESTORE.md

.DESCRIPTION
  1. Pre-flight: tools, CA certificate, BitLocker on the output and restore drives, no inherited libpq settings.
  2. Asks for a short-lived Supabase access token at a hidden prompt (used as the database password).
  3. Read-only login check (role, read-only session, SSL), then one exported snapshot shared by every dump,
     the hosted row counts and the hosted security fingerprint.
  4. Three dumps streamed straight into GPG AES-256 (no plaintext dump on disk). The passphrase is typed only
     into GPG's own window: 2 entries per file (6 in total).
  5. Hand-off: you remove database access (turn Token access off / delete the rule), the script proves a new
     token login is refused, then forgets the token.
  6. GPG's cache is cleared; each file is decrypted once with a fresh entry (3 more windows) and checked.
  7. Restore into a throwaway local PostgreSQL bound to 127.0.0.1 on a BitLocker drive; row counts and the
     security fingerprint are compared with the hosted values from the same snapshot.
  8. Clean-up always runs (also on errors and Ctrl-C): local server stopped, restore folder and GPG home deleted.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProjectRef,
  [string]$OutRoot    = (Join-Path $env:USERPROFILE 'devicepulse-backup'),
  [string]$PgBin      = (Join-Path $env:USERPROFILE 'tools\pgsql17\bin'),
  [string]$DbRole     = 'supabase_read_only_user',
  [int]$RestorePort   = 55432,
  [switch]$SkipRestoreTest,
  # --- used only by Test-BackupKit.ps1 against a local stand-in server ---
  [string]$DbHost     = '',
  [int]$DbPort        = 5432,
  [string]$CaFile     = '',
  [Security.SecureString]$SelfTestToken,
  [scriptblock]$SelfTestRemoveAccess,
  [string]$SelfTestPassphrase
)
. "$PSScriptRoot\BackupLib.ps1"
$ErrorActionPreference = 'Stop'
$selfTest = [bool]$SelfTestToken
$CA_SHA256 = '700723581420DD1AC98FD7E9AC529F0EF210EADCAF87FC868A3AD7D114C2F3B7'   # Supabase Root 2021 CA (prod-ca-2021.crt)
if (-not $DbHost) { $DbHost = "db.$ProjectRef.supabase.co" }
if (-not $CaFile) { $CaFile = Join-Path $PSScriptRoot 'supabase-prod-ca-2021.crt' }
if ($selfTest -and $DbHost -ne '127.0.0.1') { throw 'self-test mode only talks to 127.0.0.1' }

$stamp  = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss-fff') + 'Z'
$OUT    = Join-Path $OutRoot $stamp
$RT     = Join-Path $env:USERPROFILE "devicepulse-restore-test-$stamp"
$GH     = Join-Path $env:USERPROFILE "devicepulse-gnupg-$stamp"
$SQLDIR = Join-Path $PSScriptRoot 'sql'
$manifest = New-Object System.Collections.Generic.List[string]
$status = 'INCOMPLETE'; $failures = New-Object System.Collections.Generic.List[string]; $warnings = New-Object System.Collections.Generic.List[string]
function Note($s) { Write-Host $s; $manifest.Add($s) }
function Fail($s) { Write-Host "FAIL: $s" -ForegroundColor Red; $manifest.Add("FAIL: $s"); $failures.Add($s) }
function Warn($s) { Write-Host "WARN: $s" -ForegroundColor Yellow; $manifest.Add("WARN: $s"); $warnings.Add($s) }
function Stop-Run($s) { Fail $s; throw "STOPPED: $s" }

$hostEnv = $null; $LocalEnv = $null; $sess = $null; $serverStarted = $false; $pass = $null; $tok = $null
New-Item -ItemType Directory -Force $OUT | Out-Null
$errLog = Join-Path $OUT 'dump-errors.log'; '' | Set-Content $errLog

try {
  Write-Host "=== Supabase backup of $ProjectRef -> $OUT ===" -ForegroundColor Cyan
  Note "Run started (UTC): $((Get-Date).ToUniversalTime().ToString('u'))"
  Note "Project ref: $ProjectRef | host: $DbHost | role: $DbRole | sslmode=verify-full$(if ($selfTest) { ' | SELF-TEST against a local stand-in' })"

  # ---------- 1. pre-flight (local only) ----------
  foreach ($exe in 'pg_dump', 'pg_dumpall', 'pg_restore', 'psql', 'initdb', 'pg_ctl', 'createdb') { if (-not (Test-Path "$PgBin\$exe.exe")) { Stop-Run "missing $PgBin\$exe.exe" } }
  if (-not (Test-Path $script:GPG)) { Stop-Run "missing $script:GPG (Git for Windows)" }
  $pgVer = (& "$PgBin\pg_dump.exe" --version); $pgMajor = [int]([regex]::Match($pgVer, '(\d+)\.\d+').Groups[1].Value)
  Note "Tools: $pgVer; $(& $script:GPG --version | Select-Object -First 1)"
  if (-not $selfTest -and (Get-FileHash $CaFile -Algorithm SHA256).Hash -ne $CA_SHA256) { Stop-Run "CA certificate hash mismatch: $CaFile" }
  foreach ($p in $OUT, $RT) { if (-not (Test-DriveEncrypted $p)) { Stop-Run "drive of $p is not BitLocker-encrypted" } }
  $inherited = 'PGSERVICE', 'PGSERVICEFILE', 'PGHOSTADDR', 'PGREQUIREAUTH', 'PGPASSFILE', 'PGSSLCERT', 'PGSSLKEY', 'PGOPTIONS', 'PGTARGETSESSIONATTRS', 'PGPASSWORD' | Where-Object { Test-Path "Env:$_" }
  if ($inherited) { Stop-Run "inherited libpq environment variables are set: $($inherited -join ', ')" }
  $free = (Get-PSDrive (Split-Path $OUT -Qualifier).TrimEnd(':')).Free
  if ($free -lt 2GB) { Stop-Run "less than 2 GB free on the output drive" }
  if (Test-Path $RT) { Stop-Run "$RT already exists" }
  Note "Pre-flight passed: tools, CA, BitLocker on output and restore drives, no inherited libpq settings, $([math]::Round($free/1GB)) GB free."

  # ---------- 2. secrets ----------
  New-IsolatedGpgHome $GH 3600
  if ($selfTest) { $pass = if ($SelfTestPassphrase) { $SelfTestPassphrase } else { New-RandomSecret }; $tok = $SelfTestToken }
  else {
    Write-Host "`nThe backup passphrase is typed ONLY into GPG's own window: 6 times while encrypting (3 files x passphrase + confirm)," -ForegroundColor Yellow
    Write-Host "then 3 more times while verifying. Use the SAME passphrase every time; save it in your password manager first." -ForegroundColor Yellow
    $tok = Read-Host 'Paste the Supabase access token (hidden)' -AsSecureString
  }
  $hostEnv = @{ PGHOST = $DbHost; PGPORT = "$DbPort"; PGUSER = $DbRole; PGDATABASE = 'postgres'; PGSSLMODE = 'verify-full'; PGSSLROOTCERT = $CaFile
                PGAPPNAME = 'devicepulse-backup'; PGCONNECT_TIMEOUT = '20'; PGPASSWORD = (ConvertTo-PlainText $tok) }
  $tok = $null

  # ---------- 3. read-only login check + one snapshot ----------
  $c = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-c', "select current_user||'|'||current_setting('default_transaction_read_only')||'|'||current_setting('server_version_num')||'|'||(select ssl from pg_stat_ssl where pid=pg_backend_pid())") $false $true $hostEnv
  $cOut = $c.P.StandardOutput.ReadToEnd().Trim(); $c.P.WaitForExit()
  if ($c.P.ExitCode -ne 0) { Add-Content $errLog "login check: $($c.Err.Result)"; Stop-Run 'login failed (see dump-errors.log); nothing was dumped' }
  Note "Login check (role|read_only|server_version_num|ssl): $cOut"
  if ($cOut -notmatch "^$([regex]::Escape($DbRole))\|on\|(\d+)\|(t|true)$") { Stop-Run 'unexpected role, session not read-only, or not SSL' }
  $srvMajor = [int][math]::Floor([int]$Matches[1] / 10000)
  if ($srvMajor -gt $pgMajor) { Stop-Run "server major $srvMajor is newer than pg_dump $pgMajor" }

  $sess = Open-SnapshotSession $PgBin $hostEnv
  if (-not $sess.Snapshot) { Stop-Run 'could not export a snapshot' }
  Note "Snapshot exported: $($sess.Snapshot) (dumps, counts and fingerprint all use it)"
  $hostedCounts = Invoke-SessionQuery $sess (Get-Content "$SQLDIR\table-counts.sql" -Raw)
  $hostedCounts | Set-Content "$OUT\hosted-counts.txt" -Encoding utf8
  $hostedFp = (Invoke-SessionQuery $sess (Get-Content "$SQLDIR\public-fingerprint.sql" -Raw)) -join ''
  $hostedFpLines = Invoke-SessionQuery $sess (Get-Content "$SQLDIR\public-fingerprint-lines.sql" -Raw)
  $hostedFpLines | Set-Content "$OUT\hosted-fingerprint-lines.txt" -Encoding utf8
  Note "Hosted: $($hostedCounts.Count) tables counted; public security fingerprint (lines|md5) $hostedFp"
  $hostedSig = Invoke-SessionQuery $sess (Get-Content "$SQLDIR\managed-schema-signature.sql" -Raw)
  $hostedSig | Set-Content "$OUT\managed-schema-signature.txt" -Encoding utf8
  Note "Managed schemas and extras: $($hostedSig -join '; ')"

  # ---------- 4. dumps -> GPG ----------
  $files = [ordered]@{
    roles = @{ f = "$OUT\roles.sql.gpg";  exe = "$PgBin\pg_dumpall.exe"; a = @('--roles-only', '--no-role-passwords', '-l', 'postgres') }
    full  = @{ f = "$OUT\full.dump.gpg";  exe = "$PgBin\pg_dump.exe";    a = @('-Fc', "--snapshot=$($sess.Snapshot)", '-d', 'postgres') }
    sql   = @{ f = "$OUT\full.sql.gpg";   exe = "$PgBin\pg_dump.exe";    a = @('-Fp', "--snapshot=$($sess.Snapshot)", '-d', 'postgres') }
  }
  if (-not $selfTest) { Write-Host "`nGPG windows will now open: passphrase + confirm, once per file." -ForegroundColor Yellow }
  foreach ($k in $files.Keys) {
    $x = $files[$k]; $t0 = Get-Date
    $r = Invoke-DumpEncrypt $x.exe $x.a $hostEnv $x.f $pass
    Add-Content $errLog "[$k] dump exit $($r.DumpExit), gpg exit $($r.GpgExit)`n$($r.DumpErr)$($r.GpgErr)"
    $size = (Get-Item $x.f -ErrorAction SilentlyContinue).Length
    Note ('Dump {0}: exit {1}, gpg {2}, {3:N0} bytes, {4:N1}s' -f $k, $r.DumpExit, $r.GpgExit, $size, ((Get-Date) - $t0).TotalSeconds)
    if ($r.DumpExit -ne 0 -or $r.GpgExit -ne 0 -or -not $size) { Stop-Run "dump $k failed (see dump-errors.log)" }
  }
  Close-SnapshotSession $sess; $sess = $null
  Note "Dumps finished (UTC): $((Get-Date).ToUniversalTime().ToString('u'))"

  # ---------- 5. hand-off: database access removed, token login must now be refused ----------
  if ($selfTest) { & $SelfTestRemoveAccess }
  else {
    $flag = Join-Path $OUT 'access-removed.flag'
    Write-Host "`nDumps done. Now delete your member access rule and turn Token access OFF in the Supabase dashboard," -ForegroundColor Cyan
    Write-Host "then press Enter here (or create $flag)." -ForegroundColor Cyan
    $deadline = (Get-Date).AddMinutes(30)
    while (-not (Test-Path $flag)) {
      try { if ([Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq 'Enter') { break } } catch {}
      if ((Get-Date) -gt $deadline) { Warn 'waited 30 minutes for access removal; testing anyway'; break }
      Start-Sleep -Milliseconds 500
    }
    Start-Sleep 10   # rule changes can take several seconds to reach new connections
  }
  $c = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-c', 'select 1') $false $true $hostEnv
  [void]$c.P.StandardOutput.ReadToEnd(); $c.P.WaitForExit()
  $why = (($c.Err.Result -split "`n") | Where-Object { $_ -match 'FATAL|error|failed' } | Select-Object -First 1) -replace 'sbp_[A-Za-z0-9_]+', '<redacted>'
  $hostEnv.PGPASSWORD = $null; $hostEnv = $null; [GC]::Collect()
  if ($c.P.ExitCode -eq 0) { Fail 'a new token login was still ACCEPTED after access removal' } else { Note "New token login after access removal: REFUSED ($($why.Trim()))" }
  Note 'Token dropped from memory.'

  # ---------- 6. verification: fresh passphrase entry per file ----------
  [void](Stop-IsolatedGpgAgent $GH)
  if (-not $selfTest) { Write-Host "`nVerification: GPG asks once per file (3 windows). Same passphrase." -ForegroundColor Yellow }
  Get-ChildItem $OUT -Filter *.gpg | ForEach-Object { '{0}  {1}' -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.Name } | Set-Content "$OUT\SHA256SUMS.txt" -Encoding ascii
  Get-Content "$OUT\SHA256SUMS.txt" | ForEach-Object { Note "  sha256 $_" }
  Get-ChildItem $OUT -Filter *.gpg | ForEach-Object { Note ('  size {0} {1:N0} bytes' -f $_.Name, $_.Length) }

  $l = Invoke-DecryptInto $files.full.f $pass "$PgBin\pg_restore.exe" @('--list') $null $null
  $toc = @($l.ConsumerOut -split "`r?`n" | Where-Object { $_ -match '^\d+;' })
  if ($l.GpgExit -ne 0 -or $l.ConsumerExit -ne 0 -or -not $toc.Count) { Stop-Run "full.dump.gpg did not decrypt or is not a readable archive (gpg $($l.GpgExit), pg_restore $($l.ConsumerExit))" }
  $toc | Set-Content "$OUT\archive-toc.txt" -Encoding utf8
  Note "full.dump.gpg: decrypts, $($toc.Count) archive entries; TABLE DATA entries $(($toc | Where-Object { $_ -match ' TABLE DATA ' }).Count)"

  $s = Invoke-DecryptInto $files.sql.f $pass $null $null $null $HashTailReader
  if ($s.GpgExit -ne 0 -or $s.ReaderResult.Tail -notmatch 'PostgreSQL database dump complete') { Stop-Run 'full.sql.gpg did not decrypt or is incomplete' }
  Note ('full.sql.gpg: decrypts, {0:N0} bytes of SQL, plaintext sha256 {1}, ends with "dump complete"' -f $s.ReaderResult.Bytes, $s.ReaderResult.Sha256)

  $rr = Invoke-DecryptInto $files.roles.f $pass $null $null $null $TextReader
  $rolesText = $rr.ReaderResult
  if ($rr.GpgExit -ne 0 -or $rolesText -notmatch 'PostgreSQL database cluster dump complete') { Stop-Run 'roles.sql.gpg did not decrypt or is incomplete' }
  if ($rolesText -match "(?i)PASSWORD '|SCRAM-SHA-256\$|md5[0-9a-f]{32}") { Stop-Run 'roles dump contains password material' }
  Note ('roles.sql.gpg: decrypts; CREATE ROLE {0}, memberships {1}, parameter grants {3}, role settings {2}; no passwords' -f ([regex]::Matches($rolesText, '(?m)^CREATE ROLE ')).Count, ([regex]::Matches($rolesText, '(?m)^GRANT (?!.* ON PARAMETER )')).Count, ([regex]::Matches($rolesText, '(?m)^ALTER ROLE \S+ SET ')).Count, ([regex]::Matches($rolesText, '(?m)^GRANT .* ON PARAMETER ')).Count)

  # ---------- 7. isolated restore test ----------
  if ($SkipRestoreTest) { Warn 'restore test skipped (-SkipRestoreTest)' }
  else {
    New-Item -ItemType Directory $RT | Out-Null
    $lpw = New-RandomSecret; Set-Content "$RT\pw.txt" $lpw -NoNewline -Encoding ascii
    & cmd /c "`"$PgBin\initdb.exe`" -D `"$RT\data`" -U restore_admin -A scram-sha-256 --pwfile `"$RT\pw.txt`" -E UTF8 --no-locale >`"$RT\initdb.out`" 2>&1"
    $initExit = $LASTEXITCODE; Remove-Item "$RT\pw.txt"
    if ($initExit -ne 0) { Stop-Run 'initdb failed' }
    if ((Invoke-PgCtl $PgBin "$RT\data" start "-c listen_addresses=127.0.0.1 -p $RestorePort" "$RT\server.log") -ne 0) { Stop-Run 'local restore server did not start' }
    $serverStarted = $true
    $LocalEnv = @{ PGHOST = '127.0.0.1'; PGPORT = "$RestorePort"; PGUSER = 'restore_admin'; PGPASSWORD = $lpw; PGSSLMODE = 'disable'; PGDATABASE = 'postgres'; PGAPPNAME = 'restore-test' }
    $lpw = $null
    Note "Restore server: PostgreSQL $pgMajor on 127.0.0.1:$RestorePort only, data in $RT (BitLocker)"

    $rp = New-Proc "$PgBin\psql.exe" @('-X', '-q', '-d', 'postgres', '-v', 'ON_ERROR_STOP=0') $true $true $LocalEnv
    $rpo = $rp.P.StandardOutput.ReadToEndAsync()
    # Test cluster only (the backup file is unchanged): PostgreSQL 16+ refuses "GRANTED BY <role>" unless that grantor holds
    # ADMIN on the role, which the original grantors (the source's bootstrap superuser) do not here. The memberships
    # themselves are kept and counted below; only the grantor attribution is dropped.
    $nGrant = ([regex]::Matches($rolesText, '(?m)^GRANT (?!.* ON PARAMETER )')).Count
    $rolesForTest = $rolesText -replace ' GRANTED BY [^;\r\n]+;', ';'
    $bytes = [Text.Encoding]::UTF8.GetBytes($rolesForTest); $rp.P.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length); $rp.P.StandardInput.Close(); $rp.P.WaitForExit()
    $rolesForTest = $null
    $rolesText = $null; $bytes = $null
    $roleErrs = @(($rp.Err.Result -split "`r?`n") | Where-Object { $_ -match 'ERROR' -and $_ -notmatch 'role "restore_admin" already exists' })
    $q = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-c', "select count(*) from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname <> 'restore_admin' and r.rolname not like 'pg\_%'") $false $true $LocalEnv
    $nMember = [int]($q.P.StandardOutput.ReadToEnd().Trim()); [void]$q.P.WaitForExit()
    if ($nMember -ne $nGrant) { Fail "role memberships restored $nMember, in dump $nGrant" } else { Note "Role memberships restored: $nMember of $nGrant" }
    if ($roleErrs.Count) { Fail "roles restore: $($roleErrs.Count) errors"; $roleErrs | ForEach-Object { $manifest.Add("  $($_.Substring(0, [Math]::Min(250, $_.Length)))") } } else { Note 'Roles restore: no errors' }

    $cd = New-Proc "$PgBin\createdb.exe" @('restore_test') $false $true $LocalEnv; $cd.P.WaitForExit()
    $x = Invoke-DecryptInto $files.full.f $pass "$PgBin\pg_restore.exe" @('-d', 'restore_test') $LocalEnv $null
    # data values are never written to the report
    $errLines = @(($x.ConsumerErr -split "`r?`n") | Where-Object { $_ -match 'pg_restore: error:|ERROR:' } | ForEach-Object { $_ -replace 'line \d+: .*$', 'line <n>: <data omitted>' } | Select-Object -Unique)
    # Expected on stock PostgreSQL: Supabase-only extensions pg_cron and supabase_vault, and objects that depend on them.
    $expected = 'pg_cron|supabase_vault|extension "pg_cron"|extension "supabase_vault"|schema "cron"|schema "vault"|cron\.|vault\.|"cron"|"vault"|errors ignored on restore'
    $unexpected = @($errLines | Where-Object { $_ -notmatch $expected })
    Note "Full restore: pg_restore exit $($x.ConsumerExit), error lines $($errLines.Count) (expected Supabase-only: $($errLines.Count - $unexpected.Count), unexpected: $($unexpected.Count))"
    $errLines | ForEach-Object { $manifest.Add("  $($_.Substring(0, [Math]::Min(250, $_.Length)))") }
    if ($x.GpgExit -ne 0) { Fail 'decrypt during restore failed' }
    if ($unexpected.Count) { Fail "$($unexpected.Count) unexpected restore errors (listed above)" }

    $q = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-d', 'restore_test', '-f', "$SQLDIR\table-counts.sql") $false $true $LocalEnv
    $restoredCounts = @($q.P.StandardOutput.ReadToEnd().Trim() -split "`r?`n" | Where-Object { $_ }); $q.P.WaitForExit()
    $restoredCounts | Set-Content "$OUT\restored-counts.txt" -Encoding utf8
    $cmp = @(Compare-Counts $hostedCounts $restoredCounts)
    $diff = @($cmp | Where-Object { -not $_.Same })
    if ($diff.Count) { $diff | ForEach-Object { Fail "row count differs: $($_.Table) hosted $($_.Hosted) restored $($_.Restored)" } }
    else { Note "Row counts: all $($cmp.Count) tables identical to the hosted snapshot" }

    $q = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-d', 'restore_test', '-f', "$SQLDIR\public-fingerprint.sql") $false $true $LocalEnv
    $restoredFp = $q.P.StandardOutput.ReadToEnd().Trim(); $q.P.WaitForExit()
    if ($restoredFp -eq $hostedFp) { Note "Security fingerprint (public): identical, $restoredFp" }
    else {
      $q = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-d', 'restore_test', '-f', "$SQLDIR\public-fingerprint-lines.sql") $false $true $LocalEnv
      $rl = @($q.P.StandardOutput.ReadToEnd().Trim() -split "`r?`n"); $q.P.WaitForExit()
      $rl | Set-Content "$OUT\restored-fingerprint-lines.txt" -Encoding utf8
      $d = Compare-Object $hostedFpLines $rl | ForEach-Object { "$($_.SideIndicator) $($_.InputObject)" }
      Fail "security fingerprint differs: hosted $hostedFp, restored $restoredFp ($(@($d).Count) differing lines, kinds/objects in restored/hosted-fingerprint-lines.txt)"
    }
  }
  $status = if ($failures.Count) { 'FAILED' } elseif ($warnings.Count) { 'PASSED WITH WARNINGS' } else { 'PASSED' }
}
catch {
  if ($failures.Count -eq 0) { Fail "error: $($_.Exception.Message)" }
  $status = 'FAILED'
}
finally {
  # ---------- 8. clean-up: always ----------
  if ($sess) { Close-SnapshotSession $sess }
  if ($hostEnv) { $hostEnv.PGPASSWORD = $null; $hostEnv = $null }
  $tok = $null; $pass = $null; $rolesText = $null
  if ($serverStarted) { $sp = Invoke-PgCtl $PgBin "$RT\data" stop $null $null; Start-Sleep 2; $manifest.Add("Restore server stopped: pg_ctl exit $sp") }
  $left = @(Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" | Where-Object { $_.CommandLine -like "*$RT*" }).Count
  if (Test-Path $RT) { Remove-Item -Recurse -Force $RT -ErrorAction SilentlyContinue }
  $LocalEnv = $null; [GC]::Collect()
  $gpgGone = Stop-IsolatedGpgAgent $GH -Delete
  $manifest.Add("Clean-up: postgres processes left $left; restore folder removed $(-not (Test-Path $RT)); GPG agent stopped and its home removed $gpgGone")
  if ($left -or (Test-Path $RT) -or -not $gpgGone) { $status = 'FAILED'; $manifest.Add('FAIL: clean-up incomplete') }
  $manifest.Add("Run finished (UTC): $((Get-Date).ToUniversalTime().ToString('u'))")
  $manifest.Add("STATUS: $status")
  $manifest | Set-Content "$OUT\backup-manifest.txt" -Encoding utf8
  Write-Host "`nSTATUS: $status   (manifest: $OUT\backup-manifest.txt)" -ForegroundColor $(if ($status -like 'PASSED*') { 'Green' } else { 'Red' })
}
[pscustomobject]@{ Status = $status; OutDir = $OUT }







