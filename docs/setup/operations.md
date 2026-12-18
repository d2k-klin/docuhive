# Run and recover DocuHive

This is the production stack and runbook. Real document intake and vault initialisation
are prerequisites for storing real files. Phone/NAS acceptance, three consecutive nightly
backups and a full host-loss rehearsal remain release gates, not results implied by this guide.

## Prepare a Linux host

Use Docker Engine with Compose 2.24 or newer, a supported Python 3, Tailscale if you want [remote access](remote-access.md), and the pinned
[restic 0.18.1 release](https://github.com/restic/restic/releases/tag/v0.18.1). Verify its
published SHA-256 before installing it; the backup script refuses other versions. No
installer is downloaded or run by this repository. Docker builds use digest-pinned bases
and the committed Python/npm locks.

Put the checkout in `/opt/docuhive`. Run host tasks as a dedicated `docuhive` user (UID/GID
1000) with access to the Docker socket. Create the SSD directories with the correct owners:

```sh
sudo install -d -o 1000 -g 1000 -m 700 /srv/docuhive/staging /srv/docuhive/overlay /srv/docuhive/backup /srv/docuhive/plugins /var/cache/docuhive
sudo install -d -o 999 -g 999 -m 700 /srv/docuhive/pg
```

Mount the NAS using the [NAS guide](nas-wd-ex2-ultra.md). Do not create or initialise the
vault underneath an absent mount. Keep the backup password and an independent backup of the
private configuration/mail encryption key off this host too; encrypted mail tokens cannot be
recovered without their original key.

Create a private `.env.production` in the checkout (mode 600), using these variable names:

```dotenv
DOCUHIVE_IMAGE=docuhive:<checked-out-git-sha>
DOCUHIVE_WEB_IMAGE=docuhive-web:<checked-out-git-sha>
POSTGRES_PASSWORD=<random-password>
DOCUHIVE_DATABASE_URL=postgresql+psycopg://docuhive:<url-encoded-password>@postgres:5432/docuhive
DOCUHIVE_SECRET_KEY=<at-least-32-random-bytes>
DOCUHIVE_PUBLIC_URL=https://your-host.your-tailnet.ts.net   # or your home address
# DOCUHIVE_LAN_HOST=docuhive.fritz.box                      # home-network option, with LAN=1
DOCUHIVE_VAULT_HOST_DIR=/srv/docuhive/vault
DOCUHIVE_STAGING_HOST_DIR=/srv/docuhive/staging
DOCUHIVE_PG_HOST_DIR=/srv/docuhive/pg
DOCUHIVE_OVERLAY_HOST_DIR=/srv/docuhive/overlay
DOCUHIVE_CONSUME_DEFAULT_OWNER=
```

Replace every placeholder. `POSTGRES_PASSWORD` and the password embedded in the URL must
match. Compose fails on missing required values. Keep immutable image references; use a
new SHA tag for each checkout rather than overwriting one tag. AI keys, mail OAuth apps and
notification settings go in `/etc/docuhive/app.env` (mode 600, or the path in
`DOCUHIVE_APP_ENV`), which every backend container reads; the values above always win. The
[installation guide](installation.md#3-write-the-configuration) lists what goes there.

```sh
make images PROD_ENV=.env.production
make up PROD_ENV=.env.production
```

Migrations run before API and workers. Create the first administrator with
`docker compose --env-file .env.production -f deploy/compose.yml run --rm api user create <name> --admin`,
register the mounted vault with `... run --rm api vault init`, then use [private HTTPS](remote-access.md). API, workers, converter
and database have no published ports. Web binds loopback. PostgreSQL's image-owned UID 999
and Gotenberg's UID 1001 differ from the app's UID 1000; all are non-root. API/workers have
outbound networking for configured providers; the converter and database have only the
internal network. Roots are read-only, with explicit writable volumes/tmpfs.

Check what the host exposes after every install or upgrade:

```bash
sudo ss -tlnp
```

DocuHive's only listener is `127.0.0.1:3000` (the web app), plus ports 80 and 443 if you
started it with the [home-network option](local-network.md). Anything else on `0.0.0.0` or
`[::]` must be a service you chose, such as SSH or Tailscale. A DocuHive port there means
the Compose file was changed; put it back on loopback.

`make logs` follows logs; `make down` stops the stack without deleting data. No production
command removes volumes. Production database downgrades are refused.

## Protect the storage

DocuHive keeps originals unchanged and readable without DocuHive, so the files themselves are
not encrypted. Protect them where they live:

- **Encrypt the disk or volume** that holds the vault, staging and database folders: LUKS on a
  Linux host, or volume encryption on the NAS. Without it, anyone who takes the disk reads the
  archive.
- **File permissions.** DocuHive creates files with `DOCUHIVE_UMASK` (default `027`): the
  DocuHive account reads and writes, its group reads, other accounts on the host or NAS get
  nothing. Use `077` to close the group too, or `022` only if another account must read the
  vault directly. Files stored before 0.6.0 keep their old permissions; close them once with
  `chmod -R o-rwx` on the vault folder.
- **Backups** made by the nightly restic job are encrypted with the restic password. Keep that
  password off this host.
- **Access** stays on your home network or your tailnet; never forward a router port to DocuHive.

## Nightly backups

Initialise each restic repository yourself, on a separate disk or remote target. Test its
access before enabling the timer. Create `/etc/docuhive/restic-password` (owner `docuhive`,
mode 600) and `/etc/docuhive/backup.env` (mode 600):

```dotenv
DOCUHIVE_PROD_ENV=/opt/docuhive/.env.production
DOCUHIVE_VAULT_HOST_DIR=/srv/docuhive/vault
DOCUHIVE_STAGING_HOST_DIR=/srv/docuhive/staging
DOCUHIVE_VAULT_ID=<registered-id-from-_system/VAULT_ID>
DOCUHIVE_BACKUP_STATE_DIR=/srv/docuhive/backup
DOCUHIVE_PLUGINS_HOST_DIR=/srv/docuhive/plugins
DOCUHIVE_STORAGE_ROOT_HOST_DIR=/srv/docuhive/storage
RESTIC_REPOSITORIES="/mnt/usb/restic b2:bucket:docuhive"
RESTIC_PASSWORD_FILE=/etc/docuhive/restic-password
RESTIC_CACHE_DIR=/var/cache/docuhive
```

Add the remote target's credentials through its documented environment variables in that
same private file. Install the units in `deploy/systemd/`, adjust paths if necessary, run
`systemctl daemon-reload`, then enable `docuhive-backup.timer` and `docuhive-backup.path`.
Mount the USB target before use; add its path to the service's `RequiresMountsFor` and
`ReadWritePaths`.

**Choosing in the app.** Administrators set the rest under **Storage health → Backup**, saved
to `_system/backup.json` in the vault, where this job reads it:

| Option | Default |
| --- | --- |
| Days and time (host timezone) | every day, 03:00 |
| Keep daily / weekly / monthly snapshots | 7 / 8 / 24 |
| Keep database dumps | 14 |
| Verify stored data, every 28 days | 5 % (0 switches it off) |
| Include files waiting to be read (staging) | on |
| Include installed plugins and your `custom/` files (`DOCUHIVE_PLUGINS_HOST_DIR`) | on |
| Include linked folders (only inside `DOCUHIVE_STORAGE_ROOT_HOST_DIR`) | off |

The timer asks every 15 minutes whether a backup is due; a backup missed while the host was off
runs at the next check. **Back up now** in the app starts one at once through the path unit.
Where backups go (`RESTIC_REPOSITORIES`) and the password never leave this file: the app shows
targets as *Target 1*, *Target 2* with whether they succeeded, never their addresses.

The script locks on SSD, checks the vault ID, stops running API/workers, creates and validates
a custom-format database dump, and backs up the vault **and SSD staging** to each target.
Writers are paused during backup to keep DB/file state consistent; capture keeps its local
queue during that window. Writers are restarted on failure too. The generated library is
excluded. Old snapshots are pruned once a week and stored data is verified every 28 days, by
the numbers chosen in the app. Originals and staged files are never pruned by this script.

Run the service once with `systemctl start docuhive-backup.service`, then inspect its journal
and `_system/backup-status.json`. Repository addresses, credentials and raw errors are omitted
from status. The authenticated setup-status endpoint and shell warn on a failed attempt or a
last successful backup older than 48 hours. A missing marker prevents status writes as well
as backups. Store the private configuration independently; the vault backup excludes the
separate overlay directory. Record three successful nights before release acceptance.

For a manual `make backup`, export the variables from the trusted backup environment first;
`PROD_ENV` selects the matching Compose file environment. Never print that environment.

## Upgrade and roll back

**Upgrading to 0.13.0.** Back up the database, vault, staging and configuration, including the mail encryption key. The upgrade helper applies `0010_mail_attachment_limit` to the intelligence database. On a development checkout run `make db-upgrade`. The new field is optional. Reuse the registered vault and keep local staging on persistent storage.

**Upgrading to 0.12.0.** Update the web app and API together for Year in review. There is no new database migration since 0.11.0. For earlier installations, follow the applicable upgrade notes below.

**Upgrading to 0.11.0.** Back up the database, vault, staging and original server key. Upgrade the API and worker together before pairing a native client. The upgrade helper applies `0012_account_edits` automatically. On a development checkout use `make db-upgrade`. Older audit entries remain visible but cannot be undone. Password-only accounts continue to work unchanged.

1. Keep the current private env file. Check out the next release in `/opt/docuhive`, make a
   second env file with new immutable image tags, and keep storage paths, credentials and
   Compose project name unchanged. Do not combine a PostgreSQL major upgrade with an app update.
2. Export the trusted backup environment, then run
   `make upgrade PROD_ENV=.env.production NEXT_ENV=.env.next`.
3. The helper validates both configurations, builds the checked-out release, stops web and
   writers, takes a quiesced backup, runs core then intelligence migrations and starts the
   new services. Check sign-in, a stored document, search and queued uploads.
4. Keep the pre-upgrade snapshot and both image tags until the checks pass. Point subsequent
   operations and the timer's `DOCUHIVE_PROD_ENV` at the new env file.

Failure before migration restarts the old services. Failure after migration leaves writers
stopped: use the [restore runbook](../../deploy/scripts/restore.md) to restore the matching DB,
vault and staging snapshot into fresh directories before starting the old images. Never run
old code against a possibly migrated production database. The disposable integration test
exercises the v0.1.0 schema → current migration path with document metadata, facts, password
hashes and token scopes preserved; it does not prove a host or NAS recovery.

Run the [drills](../../deploy/drills/README.md) on the target host before a release.

## Keeping authenticator access through upgrades and restores

Apply the core migrations before starting the updated API. Revision `0012_account_edits` leaves existing accounts on password-only sign-in. Optional enrollment needs a persistent `DOCUHIVE_SECRET_KEY` of at least 32 bytes. Keep a separate, protected backup of the original key alongside your disaster recovery plan. Restore that same key with the database. Replacing it makes enrolled authenticator secrets and recovery codes unreadable. Disable enrolled factors before a planned key replacement or downgrade and enroll again afterwards.

For a smoke test, sign in with an existing account, add a note to a synthetic document, find it in search, edit its title and select **Undo**. If using native capture, send a sample and refresh storage status on the phone. Keep its local copy until the receipt says **Stored** and you have opened the correct file in the archive.

A vault rebuild restores document notes from `meta.json`. Account credentials, authenticator state and undo history need the database backup.

## Per-document backup coverage

The Documents view checks the original file against the last verified snapshot. **Local only** means the current original has no match in that inventory. The displayed time is the last verification, even if the backup disk is now offline. **Backup unverified** means the inventory is absent or invalid. Changes to tags or metadata since that snapshot are outside this check.

For a separate backup target, have the host sync job call `deploy/scripts/backup.py`'s `publish_inventory(vault, repo, snapshot, label)` after checking the mount, repository identity and snapshot. Pass absolute paths, an immutable restic snapshot ID and a short public label. The helper restores the vault marker and originals with verification to temporary storage. Allow space for one copy of the originals. It atomically publishes `_system/backup-inventory.json` after the vault identity matches. Keep the password file and backup credentials on the host. A queued local copy alone must never trigger publication for a remote target.
