<#
.SYNOPSIS
  End-to-end test of Invoke-ProductionBackup.ps1 with DUMMY credentials against a throwaway local PostgreSQL that
  stands in for Supabase (SSL with its own test CA, plain-password login like token access, a read-only role like
  supabase_read_only_user, forced row-level security). No network access, no hosted database, no real secrets.
  Optional -Interactive also tests GPG's own passphrase window with a THROWAWAY passphrase you type.
#>
param([string]$PgBin = (Join-Path $env:USERPROFILE 'tools\pgsql17\bin'), [switch]$Interactive)
. "$PSScriptRoot\BackupLib.ps1"
$ErrorActionPreference = 'Stop'
$OSSL = 'C:\Program Files\Git\usr\bin\openssl.exe'
$T = Join-Path $env:USERPROFILE "devicepulse-backupkit-test"
$PORT = 55435
if (Test-Path $T) { throw "$T exists from an earlier run; remove it first" }
New-Item -ItemType Directory $T | Out-Null
$results = New-Object System.Collections.Generic.List[string]; $bad = 0
function Check([string]$name, [bool]$ok) { $script:results.Add(('{0}  {1}' -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name)); if (-not $ok) { $script:bad++ } }
$adminEnv = $null; $started = $false
try {
  # stand-in server: SSL certificate for 127.0.0.1 from a throwaway CA
  "[req]`ndistinguished_name=dn`nx509_extensions=v3`nprompt=no`n[dn]`nCN=127.0.0.1`n[v3]`nsubjectAltName=IP:127.0.0.1`nbasicConstraints=critical,CA:TRUE`n" | Set-Content "$T\ossl.cnf" -Encoding ascii
  & cmd /c "`"$OSSL`" req -x509 -newkey rsa:2048 -nodes -days 1 -keyout `"$T\server.key`" -out `"$T\server.crt`" -config `"$T\ossl.cnf`" >nul 2>&1"
  if (-not (Test-Path "$T\server.crt")) { throw 'test certificate generation failed' }
  $apw = New-RandomSecret; Set-Content "$T\pw.txt" $apw -NoNewline -Encoding ascii
  & cmd /c "`"$PgBin\initdb.exe`" -D `"$T\data`" -U admin -A scram-sha-256 --pwfile `"$T\pw.txt`" -E UTF8 --no-locale >`"$T\initdb.out`" 2>&1"
  Remove-Item "$T\pw.txt"
  Copy-Item "$T\server.crt", "$T\server.key" "$T\data\"
  Add-Content "$T\data\postgresql.conf" "ssl = on`nssl_cert_file = 'server.crt'`nssl_key_file = 'server.key'"
  Set-Content "$T\data\pg_hba.conf" "hostssl all dp_ro 127.0.0.1/32 password`nhostnossl all dp_ro 127.0.0.1/32 reject`nhost all admin 127.0.0.1/32 scram-sha-256" -Encoding ascii
  Check 'stand-in server starts' ((Invoke-PgCtl $PgBin "$T\data" start "-c listen_addresses=127.0.0.1 -p $PORT" "$T\server.log") -eq 0); $started = $true
  $adminEnv = @{ PGHOST = '127.0.0.1'; PGPORT = "$PORT"; PGUSER = 'admin'; PGPASSWORD = $apw; PGSSLMODE = 'disable'; PGDATABASE = 'postgres' }
  $dummy = 'sbp_' + ((1..40 | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) }) -join '')
  $setup = @"
create role dp_ro login bypassrls in role pg_read_all_data password '$dummy';
alter role dp_ro set default_transaction_read_only = on;
create role authenticated nologin; create role owner_x nologin;
create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(), email text);
insert into auth.users(email) select 'user'||g||'@example.invalid' from generate_series(1,25) g;
create table public.devices(id serial primary key, imei text, note text);
insert into public.devices(imei, note) select lpad(g::text, 15, '0'), 'n'||g from generate_series(1,3000) g;
alter table public.devices owner to owner_x;
alter table public.devices enable row level security; alter table public.devices force row level security;
create policy devices_read on public.devices for select to authenticated using (true);
grant select on public.devices to authenticated;
create function public.is_admin() returns boolean language sql stable as 'select false';
revoke execute on function public.is_admin() from public; grant execute on function public.is_admin() to authenticated;
"@
  $p = New-Proc "$PgBin\psql.exe" @('-X', '-q', '-v', 'ON_ERROR_STOP=1', '-c', $setup) $false $true $adminEnv; [void]$p.P.StandardOutput.ReadToEnd(); $p.P.WaitForExit()
  Check 'stand-in data and roles created' ($p.P.ExitCode -eq 0)

  $common = @{ ProjectRef = 'abcdefghijklmnopqrst'; PgBin = $PgBin; DbHost = '127.0.0.1'; DbPort = $PORT; CaFile = "$T\server.crt"; DbRole = 'dp_ro'; OutRoot = "$T\out"; RestorePort = 55436 }
  $global:BackupKitAdminEnv = $adminEnv   # read by the hand-off block, removed in finally
  $removeAccess = { $q = New-Proc "$PgBin\psql.exe" @('-X', '-q', '-c', 'alter role dp_ro nologin') $false $true $global:BackupKitAdminEnv; [void]$q.P.StandardOutput.ReadToEnd(); [void]$q.P.WaitForExit() }

  # 1. wrong token: must stop at the login check and dump nothing
  $wrong = ConvertTo-SecureString ($dummy + 'x') -AsPlainText -Force
  $r = & "$PSScriptRoot\Invoke-ProductionBackup.ps1" @common -SelfTestToken $wrong -SelfTestRemoveAccess $removeAccess 6>$null | Select-Object -Last 1
  Check 'wrong token: run FAILED at login' ($r.Status -eq 'FAILED')
  Check 'wrong token: no backup files written' (-not (Get-ChildItem $r.OutDir -Filter *.gpg))
  Check 'wrong token: manifest says login failed' ([bool](Select-String -Path "$($r.OutDir)\backup-manifest.txt" -Pattern 'login failed' -Quiet))

  # 2. full run
  $good = ConvertTo-SecureString $dummy -AsPlainText -Force
  $r = & "$PSScriptRoot\Invoke-ProductionBackup.ps1" @common -SelfTestToken $good -SelfTestRemoveAccess $removeAccess 6>$null | Select-Object -Last 1
  $m = Get-Content "$($r.OutDir)\backup-manifest.txt"
  if ($r.Status -ne 'PASSED') { $m | ForEach-Object { Write-Host "  manifest: $_" } }
  Check "full run status PASSED (got $($r.Status))" ($r.Status -eq 'PASSED')
  Check 'three encrypted files' ((Get-ChildItem $r.OutDir -Filter *.gpg).Count -eq 3)
  Check 'SHA256SUMS lists three files' (@(Get-Content "$($r.OutDir)\SHA256SUMS.txt").Count -eq 3)
  Check 'snapshot shared by dumps and counts' ([bool]($m -match 'Snapshot exported: '))
  Check 'row counts identical' ([bool]($m -match 'Row counts: all \d+ tables identical'))
  Check 'forced-RLS table fully dumped (3000 rows)' ([bool](Select-String -Path "$($r.OutDir)\restored-counts.txt" -Pattern '^public\.devices 3000$' -Quiet))
  Check 'security fingerprint identical' ([bool]($m -match 'Security fingerprint \(public\): identical'))
  Check 'token login refused after access removal' ([bool]($m -match 'New token login after access removal: REFUSED'))
  Check 'roles dump has no passwords' ([bool]($m -match 'roles.sql.gpg: decrypts; .* no passwords'))
  Check 'clean-up complete' ([bool]($m -match 'postgres processes left 0; restore folder removed True; GPG agent stopped and its home removed True'))
  $plainHit = $false
  foreach ($f in Get-ChildItem $r.OutDir -Filter *.gpg) { $txt = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($f.FullName)); if ($txt -match 'CREATE TABLE|example\.invalid|000000000000001') { $plainHit = $true } }
  Check 'encrypted files contain no readable SQL or data' (-not $plainHit)
  $leak = Get-ChildItem "$T\out" -Recurse -File | Where-Object { $_.Extension -ne '.gpg' } | Select-String -SimpleMatch -Pattern $dummy, 'example.invalid' -List
  Check 'no token or personal data in any plain file' (-not $leak)
  Check 'no restore-test or GPG folders left' (-not (Get-ChildItem $env:USERPROFILE -Directory -Filter 'devicepulse-restore-test-*') -and -not (Get-ChildItem $env:USERPROFILE -Directory -Filter 'devicepulse-gnupg-*'))

  # 3. wrong passphrase cannot open a file
  $w = Invoke-DecryptInto (Get-ChildItem $r.OutDir -Filter full.dump.gpg).FullName (New-RandomSecret) "$PgBin\pg_restore.exe" @('--list') $null $null
  Check 'wrong passphrase rejected' ($w.GpgExit -ne 0)

  # 4. optional: GPG's own window with a throwaway passphrase
  if ($Interactive) {
    Write-Host "`nInteractive check: GPG windows will open. Type a THROWAWAY passphrase (e.g. test-test-1234), not a real one." -ForegroundColor Yellow
    $gh = Join-Path $env:USERPROFILE 'devicepulse-gnupg-kittest'; New-IsolatedGpgHome $gh 600
    $f = "$T\window-test.gpg"
    $e = Invoke-DumpEncrypt "$PgBin\pg_dump.exe" @('--version') $null $f $null
    [void](Stop-IsolatedGpgAgent $gh)
    $d = Invoke-DecryptInto $f $null $null $null $null $TextReader
    Check 'GPG window: encrypt then decrypt after cache cleared' ($e.GpgExit -eq 0 -and $d.GpgExit -eq 0 -and $d.ReaderResult -match 'pg_dump')
    Check 'GPG window test home removed' (Stop-IsolatedGpgAgent $gh -Delete)
    $script:GpgEnv = $null
  }
}
catch { Check "test harness error: $($_.Exception.Message)" $false }
finally {
  if ($started) { [void](Invoke-PgCtl $PgBin "$T\data" stop $null $null); Start-Sleep 2 }
  $adminEnv = $null; $apw = $null; $dummy = $null; Remove-Variable -Scope Global BackupKitAdminEnv -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $T -ErrorAction SilentlyContinue
  Check 'test folder removed' (-not (Test-Path $T))
  $results | ForEach-Object { Write-Host $_ -ForegroundColor $(if ($_ -like 'PASS*') { 'Green' } else { 'Red' }) }
  Write-Host ("`n{0} checks, {1} failed" -f $results.Count, $bad)
}
if ($bad) { exit 1 }


