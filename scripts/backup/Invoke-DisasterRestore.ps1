<#
.SYNOPSIS
  Restore a backup made by Invoke-ProductionBackup.ps1 into a NEW, empty Supabase project, then verify it.
  Procedure: docs/operations/PRODUCTION_BACKUP_RESTORE.md, section 6.

.DESCRIPTION
  What is restored, in ONE transaction (any error rolls everything back, so a fixed retry starts clean):
    - the application schema(s) (public; supabase_migrations when the new project lacks it): tables, types, functions,
      grants, RLS policies, constraints, indexes, triggers, the postgres role's default privileges
    - data of public, auth and storage (Supabase's own migration-tracking tables excepted), loaded with
      session_replication_role = replica so no trigger fires during the load
    - triggers and policies that the application added to auth / storage tables (e.g. the signup trigger on auth.users)
    - realtime publication membership of application tables
  Then, outside that transaction: pg_cron jobs are re-created with cron.schedule().
  Not restored on purpose: auth sessions and refresh tokens (users sign in again; the new project has a new JWT secret
  anyway), Supabase-managed schemas (realtime, extensions, graphql, vault internals), roles (a new project already has
  every role Production uses).

  Refuses to run when: the target is the Production host, the target is not empty, its auth/storage schema shape
  differs from the backup's, an extension the backup uses is not enabled, the backup has Vault secrets, or the backup
  did not pass its own verification.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$BackupDir,
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]{20}$')][string]$TargetProjectRef,
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]{20}$')][string]$ProductionRef,
  [string]$PgBin      = (Join-Path $env:USERPROFILE 'tools\pgsql17\bin'),
  [string]$TargetUser = 'postgres',
  [switch]$RestoreAuthSessions,
  # --- used only by Test-DisasterRestore.ps1 against a local stand-in ---
  [string]$DbHost     = '',
  [int]$DbPort        = 5432,
  [string]$CaFile     = '',
  [Security.SecureString]$SelfTestPassword,
  [string]$SelfTestPassphrase
)
. "$PSScriptRoot\BackupLib.ps1"
$ErrorActionPreference = 'Stop'
$selfTest = [bool]$SelfTestPassword
$CA_SHA256 = '700723581420DD1AC98FD7E9AC529F0EF210EADCAF87FC868A3AD7D114C2F3B7'
if ($TargetProjectRef -eq $ProductionRef) { throw 'the target project is Production; refusing' }
if (-not $DbHost) { $DbHost = "db.$TargetProjectRef.supabase.co" }
if (-not $CaFile) { $CaFile = Join-Path $PSScriptRoot 'supabase-prod-ca-2021.crt' }
if ($DbHost -match [regex]::Escape($ProductionRef)) { throw 'the target host is the Production host; refusing' }
if ($selfTest -and $DbHost -ne '127.0.0.1') { throw 'self-test mode only talks to 127.0.0.1' }

$SQLDIR = Join-Path $PSScriptRoot 'sql'
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss-fff') + 'Z'
$RUN = Join-Path $BackupDir "restore-$TargetProjectRef-$stamp"
$GH = Join-Path $env:USERPROFILE "devicepulse-gnupg-restore-$stamp"
$DUMP = Join-Path $BackupDir 'full.dump.gpg'
$APP_SCHEMAS = @('public')
$MANAGED_DATA_SCHEMAS = @('auth', 'storage')
$MANAGED_TRACKING = @('auth.schema_migrations', 'storage.migrations')
$SESSION_TABLES = @('auth.sessions', 'auth.refresh_tokens', 'auth.mfa_amr_claims', 'auth.one_time_tokens', 'auth.flow_state')
$SESSION_SEQS = @('auth.refresh_tokens_id_seq')
$manifest = New-Object System.Collections.Generic.List[string]; $failures = New-Object System.Collections.Generic.List[string]
function Note($s) { Write-Host $s; $manifest.Add($s) }
function Fail($s) { Write-Host "FAIL: $s" -ForegroundColor Red; $manifest.Add("FAIL: $s"); $failures.Add($s) }
function Stop-Run($s) { Fail $s; throw "STOPPED: $s" }
function Invoke-TargetSql([string]$sql, [switch]$AllowError) {
  $p = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-v', 'ON_ERROR_STOP=1', '-f', '-') $true $true $script:tEnv
  $o = $p.P.StandardOutput.ReadToEndAsync()
  $b = [Text.Encoding]::UTF8.GetBytes($sql); $p.P.StandardInput.BaseStream.Write($b, 0, $b.Length); $p.P.StandardInput.Close(); $p.P.WaitForExit()
  if ($p.P.ExitCode -ne 0 -and -not $AllowError) { throw "target query failed: $(($p.Err.Result -split "`n" | Select-Object -First 2) -join ' ')" }
  [pscustomobject]@{ Exit = $p.P.ExitCode; Lines = @($o.Result.Trim() -split "`r?`n" | Where-Object { $_ -ne '' }); Err = $p.Err.Result }
}
# pg_restore --list line: "<id>; <tableoid> <oid> <DESC> <namespace> <tag...> <owner>"
$MULTI = 'PUBLICATION TABLES IN SCHEMA', 'MATERIALIZED VIEW DATA', 'SEQUENCE OWNED BY', 'PUBLICATION TABLE', 'MATERIALIZED VIEW', 'PROCEDURAL LANGUAGE', 'OPERATOR FAMILY', 'OPERATOR CLASS', 'TEXT SEARCH CONFIGURATION', 'TEXT SEARCH DICTIONARY', 'TEXT SEARCH PARSER', 'TEXT SEARCH TEMPLATE', 'EVENT TRIGGER', 'FOREIGN TABLE', 'FOREIGN DATA WRAPPER', 'USER MAPPING', 'ACCESS METHOD', 'FK CONSTRAINT', 'CHECK CONSTRAINT', 'ROW SECURITY', 'INDEX ATTACH', 'TABLE ATTACH', 'DEFAULT ACL', 'LARGE OBJECT', 'SEQUENCE SET', 'SHELL TYPE', 'TABLE DATA'
function ConvertFrom-TocLine([string]$l) {
  if ($l -notmatch '^(\d+); (\d+) (\d+) (.+)$') { return $null }
  $rest = $Matches[4]; $desc = $null
  foreach ($d in $MULTI) { if ($rest.StartsWith("$d ")) { $desc = $d; break } }
  if (-not $desc) { $desc = $rest.Split(' ')[0] }
  $parts = $rest.Substring($desc.Length + 1).Split(' ')
  [pscustomobject]@{ Line = $l; Desc = $desc; Ns = $parts[0]; Tag = ($parts[1..($parts.Count - 2)] -join ' '); Owner = $parts[-1] }
}

$tEnv = $null; $pass = $null; $status = 'INCOMPLETE'
New-Item -ItemType Directory -Force $RUN | Out-Null
try {
  Write-Host "=== Disaster restore of $BackupDir into project $TargetProjectRef ===" -ForegroundColor Cyan
  Note "Run started (UTC): $((Get-Date).ToUniversalTime().ToString('u'))"
  Note "Backup: $BackupDir | target: $DbHost as $TargetUser | sslmode=verify-full$(if ($selfTest) { ' | SELF-TEST against a local stand-in' })"

  # ---------- 1. the backup itself ----------
  $bm = Get-Content "$BackupDir\backup-manifest.txt" -ErrorAction SilentlyContinue
  if (-not ($bm -match '^STATUS: PASSED')) { Stop-Run 'the backup did not pass its own verification (backup-manifest.txt)' }
  foreach ($l in Get-Content "$BackupDir\SHA256SUMS.txt") {
    $h, $n = $l -split '\s+', 2
    if ((Get-FileHash "$BackupDir\$n" -Algorithm SHA256).Hash.ToLower() -ne $h) { Stop-Run "checksum mismatch: $n" }
  }
  $hostedCounts = Get-Content "$BackupDir\hosted-counts.txt"
  $hostedFp = (($bm | Where-Object { $_ -match 'public security fingerprint \(lines\|md5\) (\S+)' } | Select-Object -First 1) -replace '^.*\(lines\|md5\) ', '').Trim()
  $hostedFpLines = Get-Content "$BackupDir\hosted-fingerprint-lines.txt"
  $sigFile = "$BackupDir\managed-schema-signature.txt"
  if (-not (Test-Path $sigFile)) { Stop-Run 'managed-schema-signature.txt missing: take a new backup with the current kit' }
  $sig = @{}; foreach ($l in Get-Content $sigFile) { $a, $b = $l -split ' ', 2; $sig[$a] = $b }
  Note "Backup passed its checks: SHA256SUMS match; managed schemas and extras: $((Get-Content $sigFile) -join '; ')"
  foreach ($x in 'cron.job', 'vault.secrets', 'storage.objects') { if ($sig[$x] -notmatch '^(\d+|absent)$') { Stop-Run "the backup could not count $x ($($sig[$x])); take a new backup" } }
  if ($sig['vault.secrets'] -notin @('0', 'absent')) { Stop-Run "the backup holds $($sig['vault.secrets']) Vault secrets; they cannot be read with a new project's key. Re-create them by hand first." }
  if (-not $CaFile -or -not (Test-Path $CaFile)) { Stop-Run "CA file missing: $CaFile" }
  if (-not $selfTest -and (Get-FileHash $CaFile -Algorithm SHA256).Hash -ne $CA_SHA256) { Stop-Run 'CA certificate hash mismatch' }

  # ---------- 2. secrets ----------
  New-IsolatedGpgHome $GH 1800
  if ($selfTest) { $pw = $SelfTestPassword; $pass = $SelfTestPassphrase }
  else {
    Write-Host "You will type: the NEW project's database password (hidden prompt here), then the backup passphrase once, in GPG's window." -ForegroundColor Yellow
    $pw = Read-Host "Database password of the NEW project $TargetProjectRef (hidden)" -AsSecureString
  }
  $tEnv = @{ PGHOST = $DbHost; PGPORT = "$DbPort"; PGUSER = $TargetUser; PGDATABASE = 'postgres'; PGSSLMODE = 'verify-full'; PGSSLROOTCERT = $CaFile
             PGAPPNAME = 'devicepulse-restore'; PGCONNECT_TIMEOUT = '20'; PGPASSWORD = (ConvertTo-PlainText $pw) }
  $pw = $null

  # ---------- 3. the target: right project, empty, same managed schemas ----------
  $r = Invoke-TargetSql "select current_user||'|'||(select ssl from pg_stat_ssl where pid=pg_backend_pid())||'|'||(select count(*) from pg_tables where schemaname='public')||'|'||(select count(*) from auth.users)||'|'||(to_regnamespace('supabase_migrations') is not null)"
  Note "Target (user|ssl|public tables|auth users|has supabase_migrations): $($r.Lines[0])"
  $u, $ssl, $pt, $au, $hasMig = $r.Lines[0] -split '\|'
  if ($u -ne $TargetUser -or $ssl -notin 't', 'true') { Stop-Run 'unexpected user or not SSL' }
  if ([int]$pt -ne 0 -or [int]$au -ne 0) { Stop-Run "target is not empty ($pt public tables, $au users): restore only into a NEW project" }
  if ($hasMig -notin 't', 'true') { $APP_SCHEMAS += 'supabase_migrations' }
  $tSig = @{}; foreach ($l in (Invoke-TargetSql (Get-Content "$SQLDIR\managed-schema-signature.sql" -Raw)).Lines) { $a, $b = $l -split ' ', 2; $tSig[$a] = $b }
  foreach ($k in 'auth_columns', 'storage_columns') {
    if ($tSig[$k] -ne $sig[$k]) { Stop-Run "$k differ between the backup ($($sig[$k])) and the new project ($($tSig[$k])): Supabase changed its schema; loading the data needs a manual mapping" }
  }
  Note 'Target auth and storage schemas have the same shape as the backup.'
  $r = Invoke-TargetSql "begin; set local session_replication_role = replica; rollback;" -AllowError
  if ($r.Exit -ne 0) { Stop-Run "the target user may not set session_replication_role: $(($r.Err -split "`n")[0])" }

  # ---------- 4. table of contents and restore list ----------
  $l = Invoke-DecryptInto $DUMP $pass "$PgBin\pg_restore.exe" @('--list') $null $null
  if ($l.GpgExit -ne 0 -or $l.ConsumerExit -ne 0) { Stop-Run "could not read the archive (gpg $($l.GpgExit), pg_restore $($l.ConsumerExit))" }
  $toc = @($l.ConsumerOut -split "`r?`n" | ForEach-Object { ConvertFrom-TocLine $_ } | Where-Object { $_ })
  # fail closed: every entry must parse to a known namespace, or a misread entry type could silently drop e.g. RLS
  $knownNs = @('-', 'public', 'pg_catalog') + @($toc | Where-Object { $_.Desc -eq 'SCHEMA' } | ForEach-Object { $_.Tag })
  $odd = @($toc | Where-Object { $_.Ns -notin $knownNs })
  if ($odd.Count) { Stop-Run "unrecognised archive entries, e.g. '$(($odd[0].Line -split ' ', 4)[3])': extend the TOC parser before restoring" }
  Note "Archive: $($toc.Count) entries, all recognised"

  $needExt = @($toc | Where-Object { $_.Desc -eq 'EXTENSION' -and $_.Tag -ne 'plpgsql' } | ForEach-Object { $_.Tag })
  $haveExt = @((Invoke-TargetSql 'select extname from pg_extension').Lines)
  $missingExt = @($needExt | Where-Object { $_ -notin $haveExt })
  if ($missingExt.Count) { Stop-Run "enable these extensions in the new project first (Database > Extensions): $($missingExt -join ', ')" }
  $cronJobs = [int]($sig['cron.job'] -replace 'absent', '0')
  if ($cronJobs -gt 0 -and -not (Invoke-TargetSql "select to_regprocedure('cron.schedule(text,text,text)') is not null").Lines[0].StartsWith('t')) { Stop-Run 'the backup has pg_cron jobs: enable pg_cron in the new project first' }

  $tTrig = @((Invoke-TargetSql "select n.nspname||' '||c.relname||' '||t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('auth','storage')").Lines)
  $tPol = @((Invoke-TargetSql "select schemaname||' '||tablename||' '||policyname from pg_policies where schemaname in ('auth','storage')").Lines)
  $tPubs = @((Invoke-TargetSql 'select pubname from pg_publication').Lines)
  $tPubTables = @((Invoke-TargetSql "select pubname||' '||schemaname||' '||tablename from pg_publication_tables").Lines)

  $skipData = @($MANAGED_TRACKING); if (-not $RestoreAuthSessions) { $skipData += $SESSION_TABLES + $SESSION_SEQS }
  $pick = New-Object System.Collections.Generic.List[string]; $why = @{}
  foreach ($e in $toc) {
    $take = $false; $reason = $null
    if ($e.Desc -eq 'PUBLICATION TABLE') {
      $pub, $tbl = $e.Tag -split ' ', 2
      $take = ($e.Ns -in $APP_SCHEMAS) -and ($pub -in $tPubs) -and ("$pub $($e.Ns) $tbl" -notin $tPubTables); $reason = 'realtime publication'
    }
    elseif ($e.Desc -in 'PUBLICATION', 'EXTENSION', 'DATABASE', 'ENCODING', 'STDSTRINGS', 'SEARCHPATH') { }
    elseif ($e.Desc -in 'SCHEMA') { $take = ($e.Tag -in $APP_SCHEMAS) -and $e.Tag -ne 'public'; $reason = 'schema' }
    elseif ($e.Ns -eq '-' -and $e.Tag -match '^SCHEMA (\S+)$') { $take = ($Matches[1] -in $APP_SCHEMAS) -and $Matches[1] -ne 'public'; $reason = 'schema comment/grant' }
    elseif ($e.Desc -eq 'DEFAULT ACL') { $take = ($e.Ns -in $APP_SCHEMAS) -and ($e.Owner -eq $TargetUser); $reason = 'default privileges' }
    elseif ($e.Ns -in $APP_SCHEMAS) { $take = $true; $reason = 'application schema' }
    elseif ($e.Ns -in $MANAGED_DATA_SCHEMAS -and $e.Desc -in 'TABLE DATA', 'SEQUENCE SET') {
      $take = "$($e.Ns).$(($e.Tag -split ' ')[0])" -notin $skipData; $reason = 'managed data'
    }
    elseif ($e.Ns -in $MANAGED_DATA_SCHEMAS -and $e.Desc -eq 'TRIGGER') { $take = "$($e.Ns) $($e.Tag)" -notin $tTrig; $reason = 'app trigger on managed table' }
    elseif ($e.Ns -in $MANAGED_DATA_SCHEMAS -and $e.Desc -eq 'POLICY') { $take = "$($e.Ns) $($e.Tag)" -notin $tPol; $reason = 'app policy on managed table' }
    if ($take) { $pick.Add($e.Line); $why[$reason] = 1 + [int]$why[$reason] }
  }
  $pick | Set-Content "$RUN\restore-list.txt" -Encoding ascii
  Note "Restore list: $($pick.Count) of $($toc.Count) entries ($(($why.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name) $($_.Value)" }) -join ', ')); skipped data: $($skipData -join ', ')"

  # ---------- 5. restore, one transaction ----------
  # pg_dump writes grants relative to PostgreSQL's built-in defaults. A Supabase project adds default privileges for
  # postgres (e.g. EXECUTE for anon on every new function), which would silently widen access on restored objects.
  # So, inside the same transaction, the target's default privileges of the restoring role are reset first; the
  # backup's own DEFAULT ACL entries then re-create Production's defaults at the end.
  $kind = @{ r = 'TABLES'; S = 'SEQUENCES'; f = 'FUNCTIONS'; T = 'TYPES'; n = 'SCHEMAS' }
  $defRows = @((Invoke-TargetSql "select coalesce(n.nspname,'-')||'|'||d.defaclobjtype::text||'|'||coalesce((select string_agg(case when a.grantee = 0 then 'PUBLIC' else quote_ident(a.grantee::regrole::text) end, ',') from aclexplode(d.defaclacl) a where a.grantee <> d.defaclrole), '') from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace where d.defaclrole = '$TargetUser'::regrole").Lines)
  $reset = New-Object System.Collections.Generic.List[string]
  foreach ($row in $defRows) {
    $ns, $t, $grantees = $row -split '\|', 3
    if ($ns -ne '-' -and $ns -notin $APP_SCHEMAS) { continue }
    $in = if ($ns -eq '-') { '' } else { " IN SCHEMA $ns" }
    if ($grantees) { $reset.Add("ALTER DEFAULT PRIVILEGES FOR ROLE $TargetUser$in REVOKE ALL ON $($kind[$t]) FROM $grantees;") }
    if ($ns -eq '-') {
      $reset.Add("ALTER DEFAULT PRIVILEGES FOR ROLE $TargetUser GRANT ALL ON $($kind[$t]) TO $TargetUser;")
      if ($t -eq 'f') { $reset.Add("ALTER DEFAULT PRIVILEGES FOR ROLE $TargetUser GRANT EXECUTE ON FUNCTIONS TO PUBLIC;") }
      if ($t -eq 'T') { $reset.Add("ALTER DEFAULT PRIVILEGES FOR ROLE $TargetUser GRANT USAGE ON TYPES TO PUBLIC;") }
    } else { $reset.Add("ALTER DEFAULT PRIVILEGES FOR ROLE $TargetUser$in REVOKE ALL ON $($kind[$t]) FROM $TargetUser;") }
  }
  Note "Default privileges of $TargetUser reset before the restore: $($reset.Count) statements ($(($defRows | ForEach-Object { ($_ -split '\|')[0..1] -join ':' }) -join ', '))"
  $prefix = "\set ON_ERROR_STOP on`nBEGIN;`nSET LOCAL session_replication_role = replica;`n" + ($reset -join "`n") + "`n"
  $suffix = "`nCOMMIT;`n"
  $t0 = Get-Date
  $gpgArgs = @('--batch', '--no-tty') + (Get-GpgPassArgs $pass) + @('--decrypt', ($DUMP -replace '\\', '/'))
  $g = New-Proc $script:GPG $gpgArgs $true $true $script:GpgEnv
  if ($pass) { $pb = [Text.Encoding]::UTF8.GetBytes($pass + "`n"); $g.P.StandardInput.BaseStream.Write($pb, 0, $pb.Length) }
  $g.P.StandardInput.Close()
  $rp = New-Proc "$PgBin\pg_restore.exe" @('--no-owner', '-L', "$RUN\restore-list.txt", '-f', '-') $true $true $null
  $ps = New-Proc "$PgBin\psql.exe" @('-X', '-q', '-f', '-') $true $true $tEnv
  $psOut = $ps.P.StandardOutput.ReadToEndAsync()
  $pin = $ps.P.StandardInput.BaseStream; $rin = $rp.P.StandardInput.BaseStream; $rout = $rp.P.StandardOutput.BaseStream
  $pb = [Text.Encoding]::UTF8.GetBytes($prefix); $pin.Write($pb, 0, $pb.Length)
  $feed = $g.P.StandardOutput.BaseStream.CopyToAsync($rin); $closed = $false; $pipeErr = $null
  $buf = New-Object byte[] 1048576; $rd = $rout.ReadAsync($buf, 0, $buf.Length)
  try {
    while ($true) {
      if (-not $closed -and $feed.IsCompleted) { $rin.Close(); $closed = $true }
      if ($rd.Wait(100)) { $n = $rd.Result; if ($n -eq 0) { break }; $pin.Write($buf, 0, $n); $rd = $rout.ReadAsync($buf, 0, $buf.Length) }
    }
    $pb = [Text.Encoding]::UTF8.GetBytes($suffix); $pin.Write($pb, 0, $pb.Length)
  } catch { $pipeErr = $_.Exception.Message }
  try { $pin.Close() } catch {}
  if (-not $closed) { try { [void]$feed.Wait(60000); $rin.Close() } catch {} }
  $rp.P.WaitForExit(); $ps.P.WaitForExit(); $g.P.WaitForExit(); [void]$psOut.Result
  $prefix = $null; $buf = $null
  $errs = @((($ps.Err.Result + "`n" + $rp.Err.Result) -split "`r?`n") | Where-Object { $_ -match 'error|ERROR' } | ForEach-Object { $_ -replace 'line \d+: .*$', 'line <n>: <data omitted>' -replace 'DETAIL: .*$', 'DETAIL: <data omitted>' } | Select-Object -First 10)
  Note ('Restore: psql exit {0}, pg_restore {1}, gpg {2}, {3:N1}s, one transaction' -f $ps.P.ExitCode, $rp.P.ExitCode, $g.P.ExitCode, ((Get-Date) - $t0).TotalSeconds)
  if ($ps.P.ExitCode -ne 0 -or $rp.P.ExitCode -ne 0 -or $g.P.ExitCode -ne 0 -or $pipeErr) {
    $errs | ForEach-Object { $manifest.Add("  $_") }; if ($pipeErr) { $manifest.Add("  pipe: $pipeErr") }
    Stop-Run 'restore failed and was rolled back; the new project is unchanged'
  }
  # ---------- 6. pg_cron jobs ----------
  if ($cronJobs -gt 0) {
    $cl = @($toc | Where-Object { $_.Desc -eq 'TABLE DATA' -and $_.Ns -eq 'cron' -and $_.Tag -eq 'job' } | ForEach-Object { $_.Line })
    $cl | Set-Content "$RUN\cron-list.txt" -Encoding ascii
    $c = Invoke-DecryptInto $DUMP $pass "$PgBin\pg_restore.exe" @('--data-only', '-L', "$RUN\cron-list.txt", '-f', '-') $null $null
    $copyLines = @($c.ConsumerOut -split "`n"); $cols = $null; $jobs = @()
    foreach ($ln in $copyLines) {
      $ln = $ln.TrimEnd("`r")
      if ($ln -match '^COPY cron\.job \((.+)\) FROM stdin;') { $cols = $Matches[1] -split ', '; continue }
      if ($cols -and $ln -eq '\.') { break }
      if ($cols) {
        $v = $ln.TrimEnd("`r") -split "`t"; $row = @{}
        for ($i = 0; $i -lt $cols.Count; $i++) {
          $s = $v[$i]; if ($s -eq '\N') { $s = $null } else { $s = [regex]::Replace($s, '\\(.)', { param($m) switch ($m.Groups[1].Value) { 't' { "`t" } 'n' { "`n" } 'r' { "`r" } default { $m.Groups[1].Value } } }) }
          $row[$cols[$i]] = $s
        }
        $jobs += [pscustomobject]$row
      }
    }
    foreach ($j in $jobs) {
      $q = 'q' + (New-RandomSecret 9).ToLower()
      [void](Invoke-TargetSql "select cron.schedule(`$$q`$$($j.jobname)`$$q`$, `$$q`$$($j.schedule)`$$q`$, `$$q`$$($j.command)`$$q`$);")
      if ($j.active -eq 'f') { $manifest.Add("WARN: job $($j.jobname) was inactive in the backup: disable it with cron.alter_job") }
      if ($j.username -ne $TargetUser -or $j.database -ne 'postgres') { $manifest.Add("WARN: job $($j.jobname) ran as $($j.username) on $($j.database); it now runs as $TargetUser on postgres") }
    }
    Note "pg_cron: $($jobs.Count) of $cronJobs jobs re-created ($(($jobs | ForEach-Object { "$($_.jobname) [$($_.schedule)]" }) -join ', '))"
    if ($jobs.Count -ne $cronJobs) { Fail 'not every pg_cron job was re-created' }
  }

  # ---------- 7. verification ----------
  $tc = (Invoke-TargetSql (Get-Content "$SQLDIR\table-counts.sql" -Raw)).Lines
  $tc | Set-Content "$RUN\restored-counts.txt" -Encoding utf8
  $excluded = $skipData
  $cmp = @(Compare-Counts ($hostedCounts | Where-Object { ($_ -split ' ')[0] -notin $excluded }) ($tc | Where-Object { ($_ -split ' ')[0] -notin $excluded }))
  $diff = @($cmp | Where-Object { -not $_.Same })
  if ($diff.Count) { $diff | ForEach-Object { Fail "row count differs: $($_.Table) backup $($_.Hosted) restored $($_.Restored)" } }
  else { Note "Row counts: all $($cmp.Count) tables identical to the backup (not compared on purpose: $($excluded -join ', '))" }

  $fp = ((Invoke-TargetSql (Get-Content "$SQLDIR\public-fingerprint.sql" -Raw)).Lines -join '')
  if ($fp -eq $hostedFp) { Note "Security fingerprint (public): identical, $fp" }
  else {
    $rl = (Invoke-TargetSql (Get-Content "$SQLDIR\public-fingerprint-lines.sql" -Raw)).Lines
    $rl | Set-Content "$RUN\restored-fingerprint-lines.txt" -Encoding utf8
    $d = @(Compare-Object $hostedFpLines $rl | ForEach-Object { "$($_.SideIndicator) $(($_.InputObject -split ' ', 2)[1])" })
    Fail "security fingerprint differs: backup $hostedFp, restored $fp"; $d | Select-Object -First 20 | ForEach-Object { $manifest.Add("  $_") }
  }

  $nowTrig = @((Invoke-TargetSql "select n.nspname||' '||c.relname||' '||t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('auth','storage')").Lines)
  $wantTrig = @($toc | Where-Object { $_.Desc -eq 'TRIGGER' -and $_.Ns -in $MANAGED_DATA_SCHEMAS } | ForEach-Object { "$($_.Ns) $($_.Tag)" })
  $lostTrig = @($wantTrig | Where-Object { $_ -notin $nowTrig })
  if ($lostTrig.Count) { Fail "triggers on auth/storage missing: $($lostTrig -join ', ')" } else { Note "Triggers on auth/storage tables present: $($wantTrig.Count) ($($wantTrig -join ', '))" }
  $nowPub = @((Invoke-TargetSql "select pubname||' '||schemaname||' '||tablename from pg_publication_tables").Lines)
  $wantPub = @($toc | Where-Object { $_.Desc -eq 'PUBLICATION TABLE' -and $_.Ns -in $APP_SCHEMAS } | ForEach-Object { $p, $t = $_.Tag -split ' ', 2; "$p $($_.Ns) $t" })
  $lostPub = @($wantPub | Where-Object { $_ -notin $nowPub })
  if ($lostPub.Count) { Fail "realtime publication tables missing: $($lostPub -join ', ')" } else { Note "Realtime publication tables present: $($wantPub.Count) ($($wantPub -join ', '))" }
  if ($sig['storage.objects'] -notin @('0', 'absent')) { $manifest.Add("WARN: Production had $($sig['storage.objects']) Storage files; the backup has only their metadata. Copy the files separately.") }

  $status = if ($failures.Count) { 'FAILED' } else { 'PASSED' }
}
catch { if ($failures.Count -eq 0) { Fail "error: $($_.Exception.Message)" }; $status = 'FAILED' }
finally {
  if ($tEnv) { $tEnv.PGPASSWORD = $null; $tEnv = $null }
  $pass = $null; [GC]::Collect()
  $gone = Stop-IsolatedGpgAgent $GH -Delete
  $manifest.Add("Clean-up: password dropped; GPG agent stopped and its home removed $gone")
  $manifest.Add("Run finished (UTC): $((Get-Date).ToUniversalTime().ToString('u'))")
  $manifest.Add("STATUS: $status")
  $manifest | Set-Content "$RUN\restore-manifest.txt" -Encoding utf8
  Write-Host "`nSTATUS: $status   (manifest: $RUN\restore-manifest.txt)" -ForegroundColor $(if ($status -eq 'PASSED') { 'Green' } else { 'Red' })
}
[pscustomobject]@{ Status = $status; RunDir = $RUN }



