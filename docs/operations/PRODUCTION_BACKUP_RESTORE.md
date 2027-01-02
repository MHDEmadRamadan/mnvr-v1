# Production backup and restore

How to take an encrypted, verified backup of the Production Supabase database (DevicePulse), and how to restore it
into a new project after a disaster. The kit lives in `scripts/backup/`.

> **Status (2 Jan 2027)**
>
> | | State | Evidence |
> |---|---|---|
> | Backup script | Tested locally, **never run against Production** | `Test-BackupKit.ps1` 20/20; `Test-DisasterRestore.ps1` backs up a Supabase-like stand-in: PASSED |
> | Disaster restore script | **Rehearsed locally** with dummy data against stand-ins that copy hosted Supabase's roles, ownership and permissions; **not yet run on a real Supabase project** | `Test-DisasterRestore.ps1` 35/35 |
> | A real backup of Production | **Does not exist.** Production is on the Free plan and has no other backup | — |
>
> Until a real backup has `STATUS: PASSED`, treat Production as having no verified backup. The steps that close this
> gap need the owner's approval: see section 7.

## 1. Why this route

Production is on the Supabase **Free** plan, so there are no downloadable daily backups or point-in-time recovery, and
nobody holds the `postgres` password. The options:

| Option | What it needs | Trade-off |
|---|---|---|
| **A. Database token access + read-only role** (recommended) | Owner turns Token access on for the run, one member access rule (own user, `supabase_read_only_user`, ≤ 2 h, own /128 addresses), a scoped token | Password unchanged; sessions are read-only; needs the owner at the PC each run |
| B. Pro plan daily backups / PITR | Paid plan | Managed and scheduled, but restores only inside Supabase; costs money |
| C. Reset the `postgres` password, scheduled job | A Production credential rotation and a stored secret | Automatable, but creates a permanent full-access secret |

Token access is a **Production setting**: switching it on, adding the rule, and switching it off need the owner's
approval for each run.

## 2. What is in the backup

| File | Contents |
|---|---|
| `roles.sql.gpg` | `pg_dumpall --roles-only --no-role-passwords`: roles, attributes, memberships, parameter grants, role settings. No passwords |
| `full.dump.gpg` | `pg_dump -Fc` of the whole `postgres` database: every schema, including `auth` (users, password hashes, sessions), `storage`, `cron`, `vault`, `supabase_migrations` |
| `full.sql.gpg` | The same snapshot as plain SQL, so it can be read without `pg_restore` |
| `SHA256SUMS.txt` | Checksums of the three encrypted files |
| `hosted-counts.txt`, `restored-counts.txt` | Row counts per table (names and numbers only) |
| `hosted-fingerprint-lines.txt` | Hashed lines of the `public` security fingerprint (grants, policies, RLS, functions, triggers, constraints, columns) |
| `managed-schema-signature.txt` | Shape of the Supabase-managed `auth` and `storage` schemas, and counts of pg_cron jobs, Vault secrets and Storage files. A disaster restore compares the shape with the new project |
| `archive-toc.txt` | Table of contents of the archive |
| `backup-manifest.txt` | Every step, check and result, ending with `STATUS:` |

All three dumps come from **one exported snapshot**, shared with the counts, the fingerprint and the signature, so they
describe the same moment.

**Not in the backup:**
- project settings (Auth providers, SMTP, URL configuration, signup setting);
- API keys and the JWT secret;
- Edge Functions;
- Storage *files*: none on 2 Jan 2027 (0 buckets, 0 objects);
- Vault's encryption key: Vault had 0 secrets on 2 Jan 2027;
- Vercel settings.

Record the project settings separately, so a disaster restore can re-create them.

**Sensitivity:** the backup contains personal data and password hashes. Each file is AES-256 encrypted by GPG with a
passphrase only the owner holds. No plaintext dump is ever written to disk. Decryption always streams into the tool
that reads it.

## 3. Prerequisites (on the owner's Windows PC)

- PostgreSQL 17 client tools, unpacked at `%USERPROFILE%\tools\pgsql17\bin` (EDB portable zip, checksum verified).
  The version must be at least as new as the server's major version, and the script checks this.
- Git for Windows, which provides `gpg.exe`, `gpgconf.exe` and the passphrase window.
- BitLocker or Device Encryption on the drive that holds `%USERPROFILE%`. The script refuses to run without it,
  because the restore test briefly holds decrypted data.
- The owner signed in to the Supabase dashboard (Owner or Administrator on the project), with a password manager ready.
- No `PG*` environment variables set. The script refuses if any could redirect the connection.

## 4. Taking a backup

1. **Approval.** The owner approves this run's temporary Token access change (section 7, approval A).
2. **Dashboard, Database Settings → Database access.**
   - Turn **Token access** on.
   - Add a member access rule for the owner only:
     - role: `supabase_read_only_user`
     - Expires in: Custom, about 2 hours
     - Restricted IP addresses: the PC's current public IPv6 addresses, each as `/128`. Read them just before with
       `Get-NetIPAddress -AddressFamily IPv6 | ? IPAddress -like '2*'`.
   - SSL enforcement must already be on. It has been since 20 Dec.
3. **Account → Access Tokens → Generate new token:**
   - scoped to the Production project only
   - **Database token access: Read only**, nothing else
   - the shortest expiry
4. Save a new backup passphrase in the password manager.
5. Run, in a PowerShell window:
   ```powershell
   & .\scripts\backup\Invoke-ProductionBackup.ps1 -ProjectRef <PROD_REF>
   ```
6. Paste the token at the hidden prompt. Then type the passphrase in **GPG's own windows** only:
   - 6 times while encrypting: passphrase and confirmation for each of the 3 files.
   - 3 more times after the dumps, while verifying. GPG's memory is cleared first, so each file is proven to open
     with the passphrase you saved.
7. When the script says the dumps are done, **delete the member access rule and turn Token access off**, then press
   Enter. The script checks that a new token login is refused before continuing.
8. **Revoke the token** under Account → Access Tokens.
9. Read `backup-manifest.txt`. The run is good only if it ends with `STATUS: PASSED`.

Output goes to `%USERPROFILE%\devicepulse-backup\<UTC timestamp>\`. Keep a second copy of that folder on separate
encrypted media. Where to keep it, and whether off-site, is the owner's decision. Never put it in the repository.

### What the run checks (all must pass)

- The login is the read-only role, in a read-only session, over SSL verified against Supabase's CA (`verify-full`,
  CA file hash pinned).
- All three dumps exit 0, and GPG exits 0.
- A new token login is **refused** after access is removed.
- Each file decrypts with a fresh passphrase entry:
  - the archive is readable;
  - the SQL ends with `PostgreSQL database dump complete`;
  - the roles dump is complete and contains no password material.
- The isolated restore (section 5) passes.
- Clean-up completes: no restore server process, no restore folder, no GPG agent or GPG folder left.

## 5. Verification restore (automatic, every backup run)

The script restores into a throwaway PostgreSQL that listens only on `127.0.0.1`, on the BitLocker drive, and removes
it afterwards. It passes only if:

- roles load without errors, and the number of role memberships equals the dump's;
- `pg_restore` reports no errors except the expected Supabase-only ones: the `pg_cron` and `supabase_vault`
  extensions, and objects that depend on them, which stock PostgreSQL does not have;
- the row counts of every table in `public`, `auth`, `storage` and `supabase_migrations` equal the hosted counts from
  the same snapshot;
- the `public` security fingerprint equals the hosted one.

On the test server only, the `GRANTED BY` grantor attribution is dropped from role memberships. PostgreSQL 16+ refuses
it when the original grantor was the source's bootstrap superuser. The memberships themselves are restored and
counted, and the backup file is not changed.

This proves the backup is complete and readable. It does not prove a restore into Supabase works: that is section 6.

## 6. Disaster restore into a new Supabase project

**Never restore over Production.** Restore into a **new** project, check it, then point the app at it. Pointing the
app at it is a Production change that needs the owner's approval.

### 6.1 Why plain `pg_restore` is not enough

The rehearsal (section 8) showed that the obvious commands would bring back a project that looks complete but is
broken or less secure. `Invoke-DisasterRestore.ps1` handles each of these, and the rehearsal checks each one:

| Problem with a plain `pg_restore --schema=public` | What the script does |
|---|---|
| The signup trigger `on_auth_user_created` lives on `auth.users`, so it is not part of `public`. Without it, new users get no profile | Restores triggers and policies that the application added to `auth`/`storage` tables |
| Realtime stops: `issues` and `profiles` are no longer in the `supabase_realtime` publication | Restores the application's publication membership |
| The pg_cron job (`cleanup-expired-recycle-bin-issues`, daily 03:00 UTC) is gone | Re-creates jobs with `cron.schedule()` |
| **Access widens silently.** A new project grants `anon` EXECUTE on every new function by default. pg_dump writes grants relative to PostgreSQL's built-in defaults, so functions that Production locked down, such as admin checks, become callable by `anon` | Resets the restoring role's default privileges in `public` first, inside the same transaction. The backup's own defaults are re-created at the end |
| Loading `public` before `auth` breaks the `profiles → auth.users` foreign key; loading with triggers on creates duplicate profiles | Loads everything in one ordered transaction with `session_replication_role = replica`, then adds constraints and triggers |
| Loading `auth.schema_migrations` / `storage.migrations` clashes with the new project's own rows | Leaves Supabase's migration-tracking tables alone |
| A partial failure leaves a half-restored project | One transaction: any error rolls everything back, so a fixed retry starts clean |

**Sessions and refresh tokens are not restored on purpose.** The new project has a new JWT secret, so everyone signs in
again anyway, and old refresh tokens should not work somewhere new. Use `-RestoreAuthSessions` only if there is a
reason to. Password hashes are restored, so passwords keep working.

### 6.2 Steps

1. **Create a new Supabase project** on Postgres 17, in the same region (ap-northeast-1), with a new database
   password saved in the password manager. This needs approval C (section 7). On the Free plan, it may mean pausing
   another project first.
2. In the new project:
   - turn on SSL enforcement;
   - enable the extensions Production uses, under Database → Extensions: `pg_cron`, `pgcrypto`, `uuid-ossp`,
     `pg_stat_statements` (`supabase_vault` is preinstalled). The script refuses to start if one is missing;
   - re-create the project settings recorded earlier (Auth, SMTP, URLs, signup setting).
3. Run, in a PowerShell window:
   ```powershell
   & .\scripts\backup\Invoke-DisasterRestore.ps1 -BackupDir <backup folder> -TargetProjectRef <NEW_REF> -ProductionRef <PROD_REF>
   ```
   Type the new project's database password at the hidden prompt. Type the backup passphrase once, in GPG's window.
   The direct host `db.<ref>.supabase.co` is IPv6-only, the same as Production.
4. The script refuses to run when:
   - the target is Production, either by ref or by host;
   - the target is not empty: it has tables in `public` or any users. A wrong project is refused this way;
   - the new project's `auth`/`storage` schema has a different shape from the backup's. Supabase upgraded its schema,
     and the data needs a manual mapping first;
   - an extension is missing, the backup has Vault secrets, or the backup did not pass its own verification.
5. It then restores in one transaction, re-creates the cron jobs, and verifies:
   - row counts of every restored table equal the backup's;
   - the `public` security fingerprint is identical;
   - the triggers on `auth`/`storage` tables are present;
   - the realtime publication tables are present.
   `restore-manifest.txt` in the backup folder ends with `STATUS:`.
6. **Smoke test** before switching the app:
   - sign in as an existing user;
   - sign up a test user and check that a profile appears;
   - check that a technician cannot see admin data.
7. Switch the app, with the owner's approval. Update `NEXT_PUBLIC_SUPABASE_URL`, the anon key and the service-role
   key in Vercel, in the Production scope only.

Known limits:
- Supabase's `auth` schema changes over time. Today Production and a project created on 25 Dec 2026 have identical
  `auth` and `storage` shapes, checked 2 Jan 2027. A backup restored months later may hit the shape check and need a
  manual step.
- Vault secrets cannot be read with a new project's key. Vault is empty today.
- Storage files are not covered. There are none today.

## 7. Steps waiting for the owner's approval (prepared, not run)

| | Step | What it changes | Undo |
|---|---|---|---|
| **A** | Turn **Token access** on for one backup run, with one member access rule (own user, `supabase_read_only_user`, 2 h, the PC's two /128 addresses), then delete the rule and turn it off | A Production access setting, for about an hour | Delete the rule, turn it off. The script proves a new login is then refused |
| **B** | Take the **first real backup** (section 4): the owner creates a scoped read-only token, runs the script and types the passphrase 9 times | Nothing on Production. The database is only read | Revoke the token |
| **C** | Create a **throwaway Supabase project** and run `Invoke-DisasterRestore.ps1` into it from backup B, then delete the project | A new project in the organisation. On the Free plan, this may need another project paused | Delete the project |

After A and B, Production has a verified backup. After C, the disaster restore is proven on real Supabase, beyond the
local rehearsal. C also contains personal data from Production: keep the project private, delete it after the check,
and delete the restore manifest's run folder if it is not needed.

## 8. Testing the kit

```powershell
& .\scripts\backup\Test-BackupKit.ps1               # backup only: dummy credentials, local stand-in
& .\scripts\backup\Test-BackupKit.ps1 -Interactive  # also GPG's window; type a THROWAWAY passphrase
& .\scripts\backup\Test-DisasterRestore.ps1         # full rehearsal: backup, then restore into a "new project"
```

**`Test-BackupKit.ps1` (20 checks)** runs against a throwaway local PostgreSQL that mimics Supabase token access:
SSL with its own CA, plain-password login refused without SSL, a read-only role with `pg_read_all_data` and
`BYPASSRLS`, and a forced-RLS table. It checks that:
- a wrong token stops the run before anything is dumped;
- a full run passes, with identical row counts and fingerprint;
- token login is refused after access is removed;
- the encrypted files contain no readable SQL or data;
- no token or personal data appears in any plain file;
- a wrong passphrase is rejected;
- clean-up leaves nothing behind.

**`Test-DisasterRestore.ps1` (35 checks)** builds two throwaway clusters from `tests/supabase-standin.sql`. That file
copies what was read from the real projects on 2 Jan 2027:
- `postgres` is not a superuser, owns the database and the realtime publication, and has all privileges on `auth`
  and `storage` tables;
- `postgres` may set `session_replication_role`;
- `cron.job` belongs to `supabase_admin`;
- the same default privileges.

The "Production" cluster gets `tests/app-fixture.sql`, a fake application with the awkward parts of the real one:
- the signup trigger;
- the foreign key to `auth.users`;
- RLS with an admin check and a no-self-escalation policy;
- `SECURITY DEFINER` functions with `anon` revoked;
- realtime tables, a pg_cron job, an enum, and migration history.

It backs this up with the real backup script, then restores into the "new project" with the real restore script.
After the restore, as the application roles, it checks:
- a new signup creates a profile;
- foreign keys hold;
- an ordinary user is not admin, cannot make themselves admin, and sees only their own profile;
- `anon` cannot call the admin check;
- password hashes still verify;
- sessions were not carried over;
- the cron job, the migration history and object ownership are right.

It also checks the refusals and the roll-back:
- the restore refuses Production, a non-empty target, and a changed `auth` schema;
- a failure late in the restore leaves the new project empty;
- a second run is refused.

What the rehearsal cannot show: Supabase's real internal schemas, its `supautils` permission layer and the real
extensions. Only approval C covers those.

## 9. Limits

- PowerShell cannot overwrite strings in memory. The token, or the new project's password, sits in this process and,
  as `PGPASSWORD`, in the environment of the `psql`/`pg_dump` processes while they run. Other programs running as the
  same Windows user could read it then.
- GPG's agent holds the passphrase for at most 60 minutes per run. It is stopped, and its folder deleted, at the end,
  including on errors and Ctrl-C.
- The `GRANTED BY` adjustment and the expected-error list apply only to the local verification server.
- The first real backup may report restore errors in the local verification that the stand-ins do not produce, for
  example from Supabase-internal schemas. The run then ends `FAILED` and lists them. Production is not affected; the
  list must be reviewed before the backup is trusted.
- The public fingerprint was changed on 2 Jan 2027 so that the order of grants no longer matters. Its value for
  Production is now `209|ff17e3bf8e2340e0b7b3c0060fef7aaa`, replacing the Dec 24 value. The project's original
  `fingerprint-query.sql` has the same ordering flaw.
