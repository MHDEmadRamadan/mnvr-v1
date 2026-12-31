# Helpers for Invoke-ProductionBackup.ps1 (Windows PowerShell 5.1).
# Secrets reach child processes only through environment variables or stdin, never command-line arguments.
$ErrorActionPreference = 'Stop'
$script:GPG     = 'C:\Program Files\Git\usr\bin\gpg.exe'
$script:GPGCONF = 'C:\Program Files\Git\usr\bin\gpgconf.exe'
$script:GpgEnv  = $null   # @{ GNUPGHOME = '<posix path>' } for an isolated gpg-agent

function ConvertTo-PlainText([Security.SecureString]$s) {
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

function New-RandomSecret([int]$len = 32) {
  $b = New-Object byte[] $len; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  [Convert]::ToBase64String($b) -replace '[+/=]', 'x'
}

# Start a process with redirected stderr (read asynchronously) and optional stdin/stdout.
function New-Proc([string]$exe, [string[]]$argList, [bool]$in, [bool]$out, [hashtable]$envVars) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $exe
  $psi.Arguments = ($argList | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } }) -join ' '
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $in
  $psi.RedirectStandardOutput = $out
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  if ($envVars) { foreach ($k in $envVars.Keys) { $psi.EnvironmentVariables[$k] = [string]$envVars[$k] } }
  $p = [System.Diagnostics.Process]::Start($psi)
  $errTask = $p.StandardError.ReadToEndAsync()
  [pscustomobject]@{ P = $p; Err = $errTask }
}

function Get-GpgPassArgs([string]$pass) {
  if ($pass) { @('--pinentry-mode', 'loopback', '--passphrase-fd', '0') } else { @() }
}

# producer stdout -> gpg AES-256 -> file. $pass = $null: GPG's own window asks (the script never sees it).
# $pass set: only for the dummy self-test (loopback, passphrase on gpg's stdin).
function Invoke-DumpEncrypt([string]$exe, [string[]]$argList, [hashtable]$envVars, [string]$outFile, [string]$pass) {
  $gpgArgs = @('--batch', '--yes', '--no-tty') + (Get-GpgPassArgs $pass) + @('--symmetric', '--cipher-algo', 'AES256',
    '--s2k-digest-algo', 'SHA512', '--s2k-count', '65011712', '--output', ($outFile -replace '\\', '/'))
  $g = New-Proc $script:GPG $gpgArgs $true $false $script:GpgEnv
  $d = New-Proc $exe $argList $false $true $envVars
  $gin = $g.P.StandardInput.BaseStream
  if ($pass) { $pb = [Text.Encoding]::UTF8.GetBytes($pass + "`n"); $gin.Write($pb, 0, $pb.Length); [Array]::Clear($pb, 0, $pb.Length) }
  $d.P.StandardOutput.BaseStream.CopyTo($gin)
  $gin.Flush(); $gin.Close()
  $d.P.WaitForExit(); $g.P.WaitForExit()
  [pscustomobject]@{ DumpExit = $d.P.ExitCode; DumpErr = $d.Err.Result; GpgExit = $g.P.ExitCode; GpgErr = $g.Err.Result }
}

# gpg decrypt -> consumer stdin, or into a scriptblock reader when $exe is empty. Plaintext never touches disk.
function Invoke-DecryptInto([string]$inFile, [string]$pass, [string]$exe, [string[]]$argList, [hashtable]$envVars, [scriptblock]$reader) {
  $gpgArgs = @('--batch', '--no-tty') + (Get-GpgPassArgs $pass) + @('--decrypt', ($inFile -replace '\\', '/'))
  $g = New-Proc $script:GPG $gpgArgs $true $true $script:GpgEnv
  if ($pass) { $pb = [Text.Encoding]::UTF8.GetBytes($pass + "`n"); $g.P.StandardInput.BaseStream.Write($pb, 0, $pb.Length); [Array]::Clear($pb, 0, $pb.Length) }
  $g.P.StandardInput.Close()
  $res = [ordered]@{}
  if ($exe) {
    $c = New-Proc $exe $argList $true $true $envVars
    $outTask = $c.P.StandardOutput.ReadToEndAsync()
    $cin = $c.P.StandardInput.BaseStream
    try { $g.P.StandardOutput.BaseStream.CopyTo($cin) } catch { $res.CopyError = $_.Exception.Message }
    try { $cin.Close() } catch {}
    try { $g.P.StandardOutput.BaseStream.CopyTo([IO.Stream]::Null) } catch {}   # consumer may stop early
    $c.P.WaitForExit(); $g.P.WaitForExit()
    $res.ConsumerExit = $c.P.ExitCode; $res.ConsumerOut = $outTask.Result; $res.ConsumerErr = $c.Err.Result
  } else {
    $res.ReaderResult = & $reader $g.P.StandardOutput.BaseStream
    $g.P.WaitForExit()
  }
  $res.GpgExit = $g.P.ExitCode; $res.GpgErr = $g.Err.Result
  [pscustomobject]$res
}

# reader: sha256, byte count and the last 2 KB as text
$script:HashTailReader = {
  param($stream)
  $sha = [Security.Cryptography.SHA256]::Create(); $buf = New-Object byte[] 1048576; $total = 0L; $tail = New-Object byte[] 0
  while (($n = $stream.Read($buf, 0, $buf.Length)) -gt 0) {
    [void]$sha.TransformBlock($buf, 0, $n, $null, 0); $total += $n
    $keep = [Math]::Min(2048, $n); $t = New-Object byte[] $keep; [Array]::Copy($buf, $n - $keep, $t, 0, $keep)
    $tail = (@($tail) + @($t)); if ($tail.Length -gt 2048) { $tail = $tail[($tail.Length - 2048)..($tail.Length - 1)] }
  }
  [void]$sha.TransformFinalBlock($buf, 0, 0)
  [pscustomobject]@{ Bytes = $total; Sha256 = ([BitConverter]::ToString($sha.Hash) -replace '-', '').ToLower(); Tail = [Text.Encoding]::UTF8.GetString([byte[]]$tail) }
}
$script:TextReader = { param($st) $ms = New-Object IO.MemoryStream; $st.CopyTo($ms); [Text.Encoding]::UTF8.GetString($ms.ToArray()) }

# pg_ctl through ShellExecute so the server never inherits (and holds open) our pipes
function Invoke-PgCtl([string]$pgBin, [string]$dataDir, [string]$action, [string]$opts, [string]$logFile) {
  $o = if ($opts) { "-o `"$opts`"" } else { '' }
  $l = if ($logFile) { "-l `"$logFile`"" } else { '' }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "$pgBin\pg_ctl.exe"
  $psi.Arguments = "-D `"$dataDir`" -w $l $o -m fast $action"
  $psi.UseShellExecute = $true
  $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
  $p = [System.Diagnostics.Process]::Start($psi)
  if (-not $p.WaitForExit(120000)) { return 999 }
  $p.ExitCode
}

# Isolated GnuPG home with a bounded passphrase cache; sets $script:GpgEnv
function New-IsolatedGpgHome([string]$dir, [int]$ttlSeconds) {
  if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
  New-Item -ItemType Directory $dir | Out-Null
  "default-cache-ttl $ttlSeconds`nmax-cache-ttl $ttlSeconds" | Set-Content "$dir\gpg-agent.conf" -Encoding ascii
  $p = ($dir -replace '\\', '/'); $p = '/' + $p.Substring(0, 1).ToLower() + $p.Substring(2)
  $script:GpgEnv = @{ GNUPGHOME = $p }
}
# Stop the isolated agent (forgets the passphrase); with -Delete also remove its home
function Stop-IsolatedGpgAgent([string]$dir, [switch]$Delete) {
  if ($script:GpgEnv) { & $script:GPGCONF --homedir $script:GpgEnv.GNUPGHOME --kill gpg-agent 2>$null; Start-Sleep 1 }
  if ($Delete) { Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue; return (-not (Test-Path $dir)) }
  $true
}

# BitLocker / Device Encryption state of a drive, readable without administrator rights (1 = on)
function Test-DriveEncrypted([string]$path) {
  $root = (Split-Path $path -Qualifier) + '\'
  $v = (New-Object -ComObject Shell.Application).NameSpace($root).Self.ExtendedProperty('System.Volume.BitLockerProtection')
  $v -eq 1
}

# A long-lived read-only psql session holding one exported snapshot, so that the dumps, the row counts and the
# fingerprint all describe the same moment of the database.
function Open-SnapshotSession([string]$pgBin, [hashtable]$envVars) {
  $s = New-Proc "$pgBin\psql.exe" @('-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1') $true $true $envVars
  $s.P.StandardInput.AutoFlush = $true
  $o = [pscustomobject]@{ S = $s; Snapshot = $null }
  $r = Invoke-SessionQuery $o "begin isolation level repeatable read, read only;`nselect pg_export_snapshot();"
  $o.Snapshot = ($r | Where-Object { $_ -match '^[0-9A-F]+-[0-9A-F]+-\d+$' } | Select-Object -First 1)
  $o
}
function Invoke-SessionQuery($sess, [string]$sql) {
  $w = $sess.S.P.StandardInput
  $w.WriteLine($sql); $w.WriteLine('\echo __END_OF_RESULT__')
  $lines = New-Object System.Collections.Generic.List[string]
  while ($true) {
    $l = $sess.S.P.StandardOutput.ReadLine()
    if ($null -eq $l) { throw "snapshot session ended unexpectedly" }
    if ($l -eq '__END_OF_RESULT__') { break }
    $lines.Add($l)
  }
  , $lines.ToArray()
}
function Close-SnapshotSession($sess) {
  try { $sess.S.P.StandardInput.WriteLine('commit;'); $sess.S.P.StandardInput.WriteLine('\q'); $sess.S.P.StandardInput.Close() } catch {}
  if (-not $sess.S.P.WaitForExit(20000)) { try { $sess.S.P.Kill() } catch {} }
}

# Compare "schema.table count" lines. Returns objects with Table, Hosted, Restored.
function Compare-Counts([string[]]$hosted, [string[]]$restored) {
  $h = @{}; foreach ($l in $hosted) { if ($l -match '^(\S+) (\d+)$') { $h[$Matches[1]] = [long]$Matches[2] } }
  $r = @{}; foreach ($l in $restored) { if ($l -match '^(\S+) (\d+)$') { $r[$Matches[1]] = [long]$Matches[2] } }
  foreach ($k in (@($h.Keys) + @($r.Keys) | Sort-Object -Unique)) {
    [pscustomobject]@{ Table = $k; Hosted = $h[$k]; Restored = $r[$k]; Same = ($h[$k] -eq $r[$k]) -and $h.ContainsKey($k) -and $r.ContainsKey($k) }
  }
}
