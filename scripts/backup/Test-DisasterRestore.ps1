<#
.SYNOPSIS
  Rehearsal of a full disaster recovery with DUMMY data, entirely on this PC:
    1. a throwaway "Production" that copies hosted Supabase's roles, ownership and permissions (tests\supabase-standin.sql)
       plus a fake application with the awkward parts of the real one (tests\app-fixture.sql);
    2. a backup of it with the real Invoke-ProductionBackup.ps1 (SSL verify-full, read-only role, GPG, local restore test);
    3. a second throwaway cluster standing in for a NEW Supabase project, restored with Invoke-DisasterRestore.ps1;
    4. checks that the restored project works: signup trigger, RLS and admin checks, foreign keys, realtime tables, the
       cron job, password hashes, and that sessions were not carried over; plus the safety refusals and roll-back.
  No network, no hosted project, no real credentials or data.
#>
param([string]$PgBin = (Join-Path $env:USERPROFILE 'tools\pgsql17\bin'), [switch]$KeepArtifacts)
. "$PSScriptRoot\BackupLib.ps1"
$ErrorActionPreference = 'Stop'
$OSSL = 'C:\Program Files\Git\usr\bin\openssl.exe'
$T = Join-Path $env:USERPROFILE 'devicepulse-dr-rehearsal'
$SRC = 55440; $DST = 55441
if (Test-Path $T) { throw "$T exists from an earlier run; remove it first" }
New-Item -ItemType Directory $T | Out-Null
$results = New-Object System.Collections.Generic.List[string]; $bad = 0
function Check([string]$name, [bool]$ok) { $script:results.Add(('{0}  {1}' -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name)); if (-not $ok) { $script:bad++ } }
function Invoke-Sql([hashtable]$envVars, [string]$sql) {
  $p = New-Proc "$PgBin\psql.exe" @('-X', '-At', '-v', 'ON_ERROR_STOP=1', '-f', '-') $true $true $envVars
  $o = $p.P.StandardOutput.ReadToEndAsync()
  $b = [Text.Encoding]::UTF8.GetBytes($sql); $p.P.StandardInput.BaseStream.Write($b, 0, $b.Length); $p.P.StandardInput.Close(); $p.P.WaitForExit()
  [pscustomobject]@{ Exit = $p.P.ExitCode; Out = $o.Result.Trim(); Err = $p.Err.Result.Trim() }
}
$started = @()
$secrets = @{}
try {
  "[req]`ndistinguished_name=dn`nx509_extensions=v3`nprompt=no`n[dn]`nCN=127.0.0.1`n[v3]`nsubjectAltName=IP:127.0.0.1`nbasicConstraints=critical,CA:TRUE`n" | Set-Content "$T\ossl.cnf" -Encoding ascii
  & cmd /c "`"$OSSL`" req -x509 -newkey rsa:2048 -nodes -days 1 -keyout `"$T\server.key`" -out `"$T\server.crt`" -config `"$T\ossl.cnf`" >nul 2>&1"
  if (-not (Test-Path "$T\server.crt")) { throw 'test certificate generation failed' }
  $secrets.admin = New-RandomSecret; $secrets.pg = New-RandomSecret; $secrets.pass = New-RandomSecret
  $secrets.token = 'sbp_' + ((1..40 | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) }) -join '')
  foreach ($c in @(@{ n = 'src'; port = $SRC }, @{ n = 'dst'; port = $DST })) {
    $d = "$T\$($c.n)"
    Set-Content "$T\pw.txt" $secrets.admin -NoNewline -Encoding ascii
    & cmd /c "`"$PgBin\initdb.exe`" -D `"$d`" -U supabase_admin -A scram-sha-256 --pwfile `"$T\pw.txt`" -E UTF8 --no-locale >`"$T\initdb-$($c.n).out`" 2>&1"
    Remove-Item "$T\pw.txt"
    Copy-Item "$T\server.crt", "$T\server.key" "$d\"
    Add-Content "$d\postgresql.conf" "ssl = on`nssl_cert_file = 'server.crt'`nssl_key_file = 'server.key'"
    Set-Content "$d\pg_hba.conf" "hostssl all supabase_read_only_user 127.0.0.1/32 password`nhostssl all postgres 127.0.0.1/32 scram-sha-256`nhost all supabase_admin 127.0.0.1/32 scram-sha-256" -Encoding ascii
    Check "$($c.n) cluster starts" ((Invoke-PgCtl $PgBin $d start "-c listen_addresses=127.0.0.1 -p $($c.port)" "$T\$($c.n).log") -eq 0); $started += $d
  }
  $adm = @{ src = @{ PGHOST = '127.0.0.1'; PGPORT = "$SRC"; PGUSER = 'supabase_admin'; PGPASSWORD = $secrets.admin; PGSSLMODE = 'disable'; PGDATABASE = 'postgres' } }
  $adm.dst = $adm.src.Clone(); $adm.dst.PGPORT = "$DST"
  $pgs = @{ src = @{ PGHOST = '127.0.0.1'; PGPORT = "$SRC"; PGUSER = 'postgres'; PGPASSWORD = $secrets.pg; PGSSLMODE = 'verify-full'; PGSSLROOTCERT = "$T\server.crt"; PGDATABASE = 'postgres' } }
  $pgs.dst = $pgs.src.Clone(); $pgs.dst.PGPORT = "$DST"
  $standin = Get-Content "$PSScriptRoot\tests\supabase-standin.sql" -Raw
  foreach ($n in 'src', 'dst') {
    $r = Invoke-Sql $adm[$n] ($standin + "`nalter role postgres password '$($secrets.pg)';`n")
    Check "$n Supabase stand-in created" ($r.Exit -eq 0); if ($r.Exit) { Write-Host $r.Err }
  }
  $r = Invoke-Sql $adm.src "alter role supabase_read_only_user password '$($secrets.token)';"
  $r = Invoke-Sql $pgs.src (Get-Content "$PSScriptRoot\tests\app-fixture.sql" -Raw)
  Check 'dummy application and data created on "Production" (as postgres)' ($r.Exit -eq 0); if ($r.Exit) { Write-Host $r.Err }
  $srcProfiles = (Invoke-Sql $pgs.src 'select count(*) from public.profiles').Out
  Check 'signup trigger ran on "Production" (6 profiles)' ($srcProfiles -eq '6')

  # ---------- backup with the real script ----------
  $global:DrAdminSrc = $adm.src
  $removeAccess = { $q = New-Proc "$PgBin\psql.exe" @('-X', '-q', '-c', 'alter role supabase_read_only_user nologin') $false $true $global:DrAdminSrc; [void]$q.P.StandardOutput.ReadToEnd(); [void]$q.P.WaitForExit() }
  $tok = ConvertTo-SecureString $secrets.token -AsPlainText -Force
  $b = & "$PSScriptRoot\Invoke-ProductionBackup.ps1" -ProjectRef 'prodprodprodprodprod' -PgBin $PgBin -DbHost '127.0.0.1' -DbPort $SRC -CaFile "$T\server.crt" `
        -DbRole 'supabase_read_only_user' -OutRoot "$T\out" -RestorePort 55442 -SelfTestToken $tok -SelfTestRemoveAccess $removeAccess -SelfTestPassphrase $secrets.pass 6>$null | Select-Object -Last 1
  if ($b.Status -ne 'PASSED') { Get-Content "$($b.OutDir)\backup-manifest.txt" | ForEach-Object { Write-Host "  backup: $_" } }
  Check "backup of the stand-in PASSED (got $($b.Status))" ($b.Status -eq 'PASSED')
  $BK = $b.OutDir
  Check 'backup recorded the managed-schema signature' ((Get-Content "$BK\managed-schema-signature.txt" -ErrorAction SilentlyContinue) -contains 'cron.job 1')

  $pgPw = ConvertTo-SecureString $secrets.pg -AsPlainText -Force
  $common = @{ BackupDir = $BK; ProductionRef = 'prodprodprodprodprod'; PgBin = $PgBin; DbHost = '127.0.0.1'; CaFile = "$T\server.crt"; SelfTestPassword = $pgPw; SelfTestPassphrase = $secrets.pass }

  # ---------- refusals ----------
  $refused = $false; try { & "$PSScriptRoot\Invoke-DisasterRestore.ps1" @common -TargetProjectRef 'prodprodprodprodprod' -DbPort $DST 6>$null | Out-Null } catch { $refused = $_.Exception.Message -match 'Production' }
  Check 'refuses when the target project is Production' $refused
  $r = & "$PSScriptRoot\Invoke-DisasterRestore.ps1" @common -TargetProjectRef 'newnewnewnewnewnewne' -DbPort $SRC 6>$null | Select-Object -Last 1
  Check 'refuses a target that is not empty (pointed at "Production" itself)' ($r.Status -eq 'FAILED' -and (Select-String "$($r.RunDir)\restore-manifest.txt" -Pattern 'target is not empty' -Quiet))
  [void](Invoke-Sql $adm.dst 'alter table auth.users add column phone text;')
  $r = & "$PSScriptRoot\Invoke-DisasterRestore.ps1" @common -TargetProjectRef 'newnewnewnewnewnewne' -DbPort $DST 6>$null | Select-Object -Last 1
  Check 'refuses when Supabase changed the auth schema (column drift)' ($r.Status -eq 'FAILED' -and (Select-String "$($r.RunDir)\restore-manifest.txt" -Pattern 'auth_columns differ' -Quiet))
  [void](Invoke-Sql $adm.dst 'alter table auth.users drop column phone;')

  # ---------- a failure late in the restore rolls everything back ----------
  [void](Invoke-Sql $adm.dst 'revoke trigger on auth.users from postgres;')
  $r = & "$PSScriptRoot\Invoke-DisasterRestore.ps1" @common -TargetProjectRef 'newnewnewnewnewnewne' -DbPort $DST 6>$null | Select-Object -Last 1
  $after = (Invoke-Sql $pgs.dst "select (select count(*) from pg_tables where schemaname='public')||'|'||(select count(*) from auth.users)").Out
  Check "failed restore is rolled back completely (public tables|users = $after)" ($r.Status -eq 'FAILED' -and $after -eq '0|0')
  [void](Invoke-Sql $adm.dst 'grant trigger on auth.users to postgres;')

  # ---------- the real rehearsal ----------
  $r = & "$PSScriptRoot\Invoke-DisasterRestore.ps1" @common -TargetProjectRef 'newnewnewnewnewnewne' -DbPort $DST 6>$null | Select-Object -Last 1
  $rm = Get-Content "$($r.RunDir)\restore-manifest.txt"
  if ($r.Status -ne 'PASSED') { $rm | ForEach-Object { Write-Host "  restore: $_" } }
  Check "disaster restore PASSED (got $($r.Status))" ($r.Status -eq 'PASSED')
  Check 'row counts identical to the backup' ([bool]($rm -match '^Row counts: all \d+ tables identical'))
  Check 'public security fingerprint identical' ([bool]($rm -match '^Security fingerprint \(public\): identical'))
  Check 'signup trigger on auth.users restored' ([bool]($rm -match 'Triggers on auth/storage tables present: 1 '))
  Check 'realtime publication tables restored' ([bool]($rm -match 'Realtime publication tables present: 2 '))
  Check 'pg_cron job re-created' ([bool]($rm -match 'pg_cron: 1 of 1 jobs re-created'))

  # ---------- does the restored project work? (checked as postgres and as app roles) ----------
  $q = Invoke-Sql $pgs.dst "begin; insert into auth.users (id, aud, role, email, raw_user_meta_data, created_at) values (gen_random_uuid(), 'authenticated', 'authenticated', 'new@example.invalid', '{""full_name"":""New""}', now()); select count(*) from public.profiles; rollback;"
  Check "new signup creates a profile via the restored trigger ($($q.Out -replace '\s+', ' '))" ($q.Out -match '(?m)^7\r?$')
  $q = Invoke-Sql $pgs.dst "select count(*) from public.profiles p where not exists (select 1 from auth.users u where u.id = p.id)"
  Check 'no orphaned profiles' ($q.Out -eq '0')
  $q = Invoke-Sql $pgs.dst "insert into public.profiles (id) values (gen_random_uuid());"
  Check 'foreign key to auth.users enforced after restore' ($q.Exit -ne 0 -and $q.Err -match 'foreign key')
  $asUser = { param($email, $sql) "begin; select set_config('request.jwt.claim.sub', (select id::text from auth.users where email = '$email'), true); set local role authenticated; $sql; rollback;" }
  $q = Invoke-Sql $pgs.dst (& $asUser 'user2@example.invalid' 'select public.is_admin()')
  Check 'RLS helper: ordinary user is not admin' ($q.Out -match '(?m)^f\r?$')
  $q = Invoke-Sql $pgs.dst (& $asUser 'user1@example.invalid' 'select public.is_admin()')
  Check 'RLS helper: admin user is admin' ($q.Out -match '(?m)^t\r?$')
  $q = Invoke-Sql $pgs.dst (& $asUser 'user2@example.invalid' "update public.profiles set role = 'admin' where id = auth.uid()")
  Check 'user cannot make themselves admin after restore' ($q.Exit -ne 0 -and $q.Err -match 'row-level security')
  $q = Invoke-Sql $pgs.dst (& $asUser 'user2@example.invalid' 'select count(*) from public.profiles')
  Check "ordinary user sees only their own profile ($($q.Out -replace '\s+', ' '))" ($q.Out -match '(?m)^1\r?$')
  $q = Invoke-Sql $pgs.dst "begin; set local role anon; select public.is_admin(); rollback;"
  Check 'anon may not call is_admin (grant restored as revoked)' ($q.Exit -ne 0 -and $q.Err -match 'permission denied')
  $q = Invoke-Sql $pgs.dst "select (select count(*) from auth.sessions)||'|'||(select count(*) from auth.refresh_tokens)||'|'||(select count(*) from auth.mfa_amr_claims)"
  Check "sessions and refresh tokens NOT carried over ($($q.Out))" ($q.Out -eq '0|0|0')
  $q = Invoke-Sql $pgs.dst "select (select count(*) from auth.schema_migrations)||'|'||(select count(*) from storage.migrations)"
  Check "new project's own auth/storage migration tables untouched ($($q.Out))" ($q.Out -eq '9|84')
  $q = Invoke-Sql $pgs.dst "select encrypted_password = extensions.crypt('not-a-real-password', encrypted_password) from auth.users where email = 'user2@example.invalid'"
  Check 'password hashes carried over (old password still verifies)' ($q.Out -eq 't')
  $q = Invoke-Sql $pgs.dst "select command||'|'||schedule||'|'||username from cron.job where jobname = 'cleanup-expired-recycle-bin-issues'"
  Check "cron job command, schedule and user ($($q.Out))" ($q.Out -eq 'select public.cleanup_recycle_bin()|0 3 * * *|postgres')
  $q = Invoke-Sql $pgs.dst "select string_agg(relname||':'||pg_get_userbyid(relowner), ',' order by relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'"
  Check "restored tables owned by postgres ($($q.Out))" ($q.Out -eq 'devices:postgres,issues:postgres,profiles:postgres')
  $q = Invoke-Sql $pgs.dst "select count(*) from supabase_migrations.schema_migrations"
  Check "migration history restored ($($q.Out) of 39)" ($q.Out -eq '39')

  # ---------- a second run must refuse (the project is no longer empty) ----------
  $r2 = & "$PSScriptRoot\Invoke-DisasterRestore.ps1" @common -TargetProjectRef 'newnewnewnewnewnewne' -DbPort $DST 6>$null | Select-Object -Last 1
  Check 'second restore into the same project refused' ($r2.Status -eq 'FAILED' -and (Select-String "$($r2.RunDir)\restore-manifest.txt" -Pattern 'target is not empty' -Quiet))

  # ---------- nothing sensitive left in plain files ----------
  $pat = @($secrets.token, $secrets.pg, $secrets.pass, $secrets.admin, 'example.invalid', '3500000000000')
  $leak = @(Get-ChildItem "$T\out" -Recurse -File | Where-Object { $_.Extension -ne '.gpg' } | Select-String -SimpleMatch -Pattern $pat -List)
  Check "no secrets, e-mails or IMEIs in any plain output file ($($leak.Count) hits)" ($leak.Count -eq 0)
  Check 'no GPG or restore-test folders left' (-not (Get-ChildItem $env:USERPROFILE -Directory -Filter 'devicepulse-gnupg-*') -and -not (Get-ChildItem $env:USERPROFILE -Directory -Filter 'devicepulse-restore-test-*'))
}
catch { Check "rehearsal harness error: $($_.Exception.Message)" $false }
finally {
  foreach ($d in $started) { [void](Invoke-PgCtl $PgBin $d stop $null $null) }
  Start-Sleep 2
  Remove-Variable -Scope Global DrAdminSrc -ErrorAction SilentlyContinue
  $secrets = $null; $adm = $null; $pgs = $null; [GC]::Collect()
  if ($KeepArtifacts) { Write-Host "artifacts kept in $T (dummy data only)" } else { Remove-Item -Recurse -Force $T -ErrorAction SilentlyContinue; Check 'rehearsal folder removed' (-not (Test-Path $T)) }
  $results | ForEach-Object { Write-Host $_ -ForegroundColor $(if ($_ -like 'PASS*') { 'Green' } else { 'Red' }) }
  Write-Host ("`n{0} checks, {1} failed" -f $results.Count, $bad)
}
if ($bad) { exit 1 }


