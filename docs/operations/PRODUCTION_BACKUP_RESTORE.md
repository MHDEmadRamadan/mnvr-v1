# Production backup and restore

How to take an encrypted, verified backup of the Production Supabase database (DevicePulse), and how to restore it.
The kit lives in `scripts/backup/`.

> **Status (31 Dec 2026).** The kit passes its end-to-end test (`Test-BackupKit.ps1`, 20 of 20 checks) against a local
> stand-in that mimics Supabase token access. It has **never been run against Production**: the last attempt was
> stopped by the owner on 24 Dec before any credential was entered. The disaster-restore section has **not been
> rehearsed**. Until both happen, treat Production as having no verified backup.

## 1. Why this route

Production is on the Supabase **Free** plan, so there are no downloadable daily backups or point-in-time recovery, and
nobody holds the `postgres` password. The options:

| Option | What it needs | Trade-off |
|---|---|---|
| **A. Database token access + read-only role** (recommended) | Owner turns Token access on for the run, one member access rule (own user, `supabase_read_only_user`, â‰¤ 2 h, own /128 addresses), a scoped token | Password unchanged; sessions are read-only; needs the owner at the PC each run |
| B. Pro plan daily backups / PITR | Paid plan | Managed and scheduled, but restores only inside Supabase; costs money |
| C. Reset the `postgres` password, scheduled job | A Production credential rotation and a stored secret | Automatable, but creates a permanent full-access secret |

Token access is a **Production setting**: switching it on, adding the rule, and switching it off need the owner's
approval for each run.

## 2. What is in the backup

| File | Contents |
|---|---|
| `roles.sql.gpg` | `pg_dumpall --roles-only --no-role-passwords`: roles, attributes, memberships, role settings. No passwords |
| `full.dump.gpg` | `pg_dump -Fc` of the whole `postgres` database: every schema, including `auth` (users, password hashes, sessions), `storage`, `cron`, `vault`, `supabase_migrations` |
| `full.sql.gpg` | The same snapshot as plain SQL, so it can be read without `pg_restore` |
| `SHA256SUMS.txt` | Checksums of the three encrypted files |
| `hosted-counts.txt`, `restored-counts.txt` | Row counts per table (names and numbers only) |
| `hosted-fingerprint-lines.txt` | Hashed lines of the `public` security fingerprint (grants, policies, RLS, functions, constraints) |
| `archive-toc.txt` | Table of contents of the archive |
| `backup-manifest.txt` | Every step, check and result, ending with `STATUS:` |

All three dumps come from **one exported snapshot**, shared with the row counts and the fingerprint, so they describe
the same moment.

**Not in the backup:** project settings (Auth providers, SMTP, URL configuration, signup setting), API keys and the
JWT secret, Edge Functions, Storage *files* (none on 31 Dec 2026: 0 buckets, 0 objects), Vault's encryption key (0 secrets on 31 Dec 2026),
Vercel settings. Record project settings separately before any disaster restore.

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
- No `PG*` environment variables set (the script refuses if any could redirect the connection).

## 4. Taking a backup

1. **Approval.** The owner approves this run's temporary Token access change.
2. **Dashboard, Database Settings â†’ Database access.**
   - Turn **Token access** on.
   - Add a member access rule for the owner only:
     - role: `supabase_read_only_user`
     - Expires in: Custom, about 2 hours
     - Restricted IP addresses: the PC's current public IPv6 addresses, each as `/128`. Read them just before with
       `Get-NetIPAddress -AddressFamily IPv6 | ? IPAddress -like '2*'`.
   - SSL enforcement must already be on. It is, since 20 Dec.
3. **Account â†’ Access Tokens â†’ Generate new token:**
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
8. **Revoke the token** under Account â†’ Access Tokens.
9. Read `backup-manifest.txt`. The run is good only if it ends with `STATUS: PASSED`.

Output: `%USERPROFILE%\devicepulse-backup\<UTC timestamp>\`. Keep a second copy of that folder on separate encrypted
media. Where to keep it (and whether off-site) is the owner's decision. Never put it in the repository.

### What the run checks (all must pass)

- The login is the read-only role, in a read-only session, over SSL verified against Supabase's CA (`verify-full`,
  CA file hash pinned).
- All three dumps exit 0, and GPG exits 0.
- A new token login is **refused** after access is removed.
- Each file decrypts with a fresh passphrase entry:
  - the archive is readable;
  - the SQL ends with `PostgreSQL database dump complete`;
  - the roles dump is complete and contains no password material.
- The isolated restore (below) passes.
- Clean-up completes: no restore server process, no restore folder, no GPG agent or GPG folder left.

## 5. Verification restore (automatic, every run)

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

## 6. Disaster restore into a new Supabase project (not yet rehearsed)

**Never restore over Production.** Restore into a **new** project, check it, then point the app at it. Pointing the
app at it is a Production change that needs the owner's approval.

1. Create a new Supabase project on Postgres 17, in the same region. On the Free plan, that means first pausing or
   deleting another project, or upgrading.
2. In the new project:
   - turn on SSL enforcement;
   - enable the extensions Production uses: `pg_cron`, `pgcrypto`, `uuid-ossp`, `pg_stat_statements`
     (`supabase_vault` is preinstalled);
   - re-create the project settings recorded earlier (Auth, SMTP, URLs, signup setting).
3. Connect as the new project's `postgres` user, `sslmode=verify-full` with `supabase-prod-ca-2021.crt`. In
   PowerShell, set `PGHOST`, `PGUSER`, `PGDATABASE`, `PGSSLMODE`, `PGSSLROOTCERT`, and type the password with
   `$env:PGPASSWORD = Read-Host -MaskInput` (PowerShell 7). Remove it afterwards.
4. Stream the decrypt into `pg_restore` through `cmd`. A PowerShell pipe is not binary-safe and corrupts the archive.
   - Application schema with its grants, policies and functions:
     ```powershell
     cmd /c "gpg --decrypt full.dump.gpg | pg_restore --no-owner --role=postgres --schema=public -d postgres"
     ```
   - Supabase-managed data, with triggers off during the load:
     ```powershell
     $env:PGOPTIONS = '-c session_replication_role=replica'
     cmd /c "gpg --decrypt full.dump.gpg | pg_restore --data-only --schema=auth --schema=storage -d postgres"
     Remove-Item Env:PGOPTIONS
     ```
   - Migration history, so the CLI sees the same applied migrations:
     ```powershell
     cmd /c "gpg --decrypt full.dump.gpg | pg_restore --schema=supabase_migrations --no-owner -d postgres"
     ```
5. Re-create the single `pg_cron` job from `full.sql.gpg`. Decrypt to the console and search for `cron.schedule`;
   don't write the decrypted SQL to disk.
6. Verify against the backup:
   - run `scripts/backup/sql/table-counts.sql` and compare with `hosted-counts.txt`;
   - run `public-fingerprint-lines.sql` and compare with `hosted-fingerprint-lines.txt`. Expect differences only
     where the new project's Supabase-managed grants differ.
7. Switch the app with the owner's approval. Update `NEXT_PUBLIC_SUPABASE_URL`, the anon key and the service-role key
   in Vercel, Production scope only. The JWT secret differs, so every user must sign in again. Password hashes carry
   over, so passwords keep working.

Known risks of this path:
- The new project's `auth` schema may be a newer version than the backup's. A data-only load can fail on changed
  columns; check `pg_restore` errors table by table.
- The Vault key differs, so restored Vault secrets cannot be read. Vault had 0 secrets on 31 Dec 2026.
- Storage files are not covered.

**Rehearse it** on a throwaway project, and record the result here, before relying on it.

## 7. Before applying the five hosted security migrations

Take a backup with this procedure first and keep its `STATUS: PASSED` manifest with the change record. Never use
`supabase db push` on Production while its migration history differs from the repository's.

## 8. Testing the kit

```powershell
& .\scripts\backup\Test-BackupKit.ps1               # dummy credentials, local stand-in only
& .\scripts\backup\Test-BackupKit.ps1 -Interactive  # also GPG's window; type a THROWAWAY passphrase
```

The test uses a throwaway local PostgreSQL that mimics Supabase token access:
- SSL with its own CA, plain-password login refused without SSL;
- a read-only role with `pg_read_all_data` and `BYPASSRLS`;
- a forced-RLS table.

It checks:
- a wrong token stops the run before anything is dumped;
- a full run passes, with identical row counts and fingerprint;
- token login is refused after access is removed;
- the encrypted files contain no readable SQL or data;
- no token or personal data appears in any plain file;
- a wrong passphrase is rejected;
- clean-up leaves nothing behind.

## 9. Limits

- PowerShell cannot overwrite strings in memory. The token sits in this process and, as `PGPASSWORD`, in the
  environment of the `psql`/`pg_dump` processes for the length of the dumps. Other programs running as the same
  Windows user could read it then.
- GPG's agent holds the passphrase for at most 60 minutes per run. It is stopped, and its folder deleted, at the end,
  including on errors and Ctrl-C.
- The `GRANTED BY` adjustment and the expected-error list apply only to the local test server.
