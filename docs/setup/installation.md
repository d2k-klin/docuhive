# Install DocuHive

This guide takes you from an empty Linux host to a signed-in household archive, in order. Each step links to the guide with the details; follow them in the order below.

To try DocuHive on your own computer first, use the [quick start](../../README.md#quick-start) instead. It runs a development copy with test settings, not something to keep real documents in.

> Before you rely on the archive, let three nightly backups run and restore one on your own host, as the [operations guide](operations.md) describes. Backup and restore are verified with synthetic data on a development machine, not on every NAS; see the [production status decision](../decisions/0005-production-status.md).

## What you need

| Thing | Why |
| --- | --- |
| A Linux host with an SSD | Runs the containers; the database and the upload staging area live on the SSD |
| Docker Engine with Compose 2.24 or newer | Runs DocuHive |
| A NAS or a second disk | Holds the vault, the folder with your documents |
| Optional: [Tailscale](https://tailscale.com) on the host and on your phones | Only for reaching DocuHive away from home ([remote access](remote-access.md)) |
| [restic 0.18.1](https://github.com/restic/restic/releases/tag/v0.18.1) and a backup disk or remote | Nightly backups |
| Optional: 16–32 GB RAM for [Ollama](https://ollama.com) | Local AI, so private documents never leave the house |

## 1. Prepare the host

Clone the repository to `/opt/docuhive`, create the `docuhive` user and the SSD folders. See [Prepare a Linux host](operations.md#prepare-a-linux-host), up to `.env.production`.

## 2. Mount the vault

Mount the NAS share at `/srv/docuhive/vault` with systemd, and check it with `findmnt`. See the [NAS guide](nas-wd-ex2-ultra.md), steps 1–5. Don't write anything into the empty folder while the NAS is not mounted.

**Choosing storage in the app.** DocuHive also mounts one parent folder, `DOCUHIVE_STORAGE_ROOT_HOST_DIR` (default `/srv/docuhive/storage`), where you mount NAS shares and disks. An admin can then pick the vault folder on **Storage health → Change storage**, or create a new folder there. It's allowed only when it is safe: an empty folder while the archive holds no documents, or the archive's own vault found at a new place. A folder with other files or another archive's vault is refused, and nothing is moved or deleted. After a switch, point the nightly backup (`DOCUHIVE_VAULT_HOST_DIR` and `DOCUHIVE_VAULT_ID` in `backup.env`) at the new folder; until then the backup refuses to run.

**Linked folders.** The same storage folder holds shares DocuHive should read in place: an admin chooses them under **Linked folders**. DocuHive only reads them; the vault keeps its searchable copy and a pointer to each file. Back them up as you do today: DocuHive's own backup covers the vault, not linked folders.

**No NAS?** Use a folder on a local disk instead. Ideally pick a second disk, not the system disk, and set `DOCUHIVE_VAULT_HOST_DIR` to it. The vault is the same plain folder tree either way: one folder per year and one per document, with the untouched original, the searchable PDF and `meta.json`. DocuHive writes each file once and never edits or deletes an original; trashed documents keep their files. **Storage health** shows the location and, on a Linux host, whether it is a network share or a local disk. With no second copy on a NAS, the [nightly backup](operations.md#nightly-backups) matters even more.

**Running on a laptop.** Register the vault while connected. Keep the database and `DOCUHIVE_STAGING_HOST_DIR` on the laptop’s persistent disk, separate from the vault. When away, leave the local mount point in place so Docker can start. New uploads and imported attachments wait on the laptop. Keep enough free space for them and protect the disk because it may hold the only copy.

The worker retries deferred files every two minutes while running. After waking the laptop, reconnect the same writable vault. **Storage health** shows how many files are waiting. If Docker still sees an empty mount after the host reconnects, restart the API and workers with the share mounted. Never initialise a second vault in the empty mount point. Existing vault files still require the share to open or download.

## 3. Write the configuration

DocuHive reads two private files. Neither belongs in the repository.

- **`/opt/docuhive/.env.production`** (mode 600): images, database password, secret key, HTTPS address and storage paths. The variable list is in the [operations guide](operations.md#prepare-a-linux-host).
- **`/etc/docuhive/app.env`** (mode 600, owner `docuhive`): AI keys, mail sign-in apps and other private settings. All containers that do work read it; the values from `.env.production` always win. Set `DOCUHIVE_APP_ENV` in `.env.production` to keep it somewhere else.

Keep a protected copy of `DOCUHIVE_SECRET_KEY` separately from your database backup. Use at least 32 random bytes. Restoring enrolled authenticator accounts and checking native upload receipts require the original key. See [upgrade and restore guidance](operations.md#keeping-authenticator-access-through-upgrades-and-restores).

Create the private app settings file on a new installation:

```bash
sudo install -d -m 755 /etc/docuhive
sudo install -m 600 -o docuhive -g docuhive /dev/null /etc/docuhive/app.env
```

Then add lines with an editor, using the names from these guides. They say `.env`; in production the same lines go in `app.env`.

- [AI providers](ai-providers.md): `DOCUHIVE_AI_OLLAMA_HOST` and the cloud keys you want. Inside a container, `localhost` is the container itself: point `DOCUHIVE_AI_OLLAMA_HOST` at the address of the machine running Ollama, such as its LAN or tailnet address, and let Ollama listen there.
- [Email accounts](mail-accounts.md): the Google or Microsoft app you created.
- [Notifications](notifications.md): push and email settings.

The two encryption keys need the DocuHive image, so they come in the next step.

## 4. Build and start

```bash
make images PROD_ENV=.env.production
```

Generate the encryption key for mail credentials with the image you just built:

```bash
docker compose --env-file .env.production -f deploy/compose.yml run --rm --no-deps api mail gen-key
```

It prints a new key. Add it to `app.env` as `DOCUHIVE_MAIL_TOKEN_KEY=<key>`. Run the command again for the notification key, and add that one as `DOCUHIVE_AI_NOTIFY_KEY=<key>`. Keep a copy of both keys somewhere other than this host: without them, saved mail accounts and notification channels have to be set up again.

```bash
make up PROD_ENV=.env.production
```

The database migrations run first; the API, workers and web app start once they finish. `make logs PROD_ENV=.env.production` follows the logs.

## 5. Create the first administrator and register the vault

The image's command is `docuhive`, so one-off commands run in a fresh API container:

```bash
docker compose --env-file .env.production -f deploy/compose.yml run --rm api user create admin --admin
```

It asks for a password (at least 12 characters). Then register the mounted vault once:

```bash
docker compose --env-file .env.production -f deploy/compose.yml run --rm api vault init
```

This writes `_system/VAULT_ID` on the NAS and stores the same ID in the database. Vault writes, scanner pickup and backups require the matching ID. Uploads can still enter the local queue.

Create an account for each household member the same way, without `--admin`. There is no sign-up page.

## 6. Turn on HTTPS

Sign-in and phone capture need HTTPS. Choose how your devices reach DocuHive:

| | Easy: home network | Advanced: also away from home |
| --- | --- | --- |
| Works | On your Wi-Fi or cable network | Anywhere, on devices you add |
| You need | Nothing extra | A Tailscale account, and its app on every device |
| Once per device | Trust DocuHive's certificate | Sign in to Tailscale |
| Guide | [Local network](local-network.md) | [Remote access](remote-access.md) |

Follow one guide, set the address it gives you as `DOCUHIVE_PUBLIC_URL`, and start the
containers again so they pick it up.

Then check what DocuHive listens on:

```bash
sudo ss -tlnp
```

With the home-network option the DocuHive lines are ports 80 and 443 plus `127.0.0.1:3000`;
with remote access only `127.0.0.1:3000`. No database or converter port may appear.

## 7. Sign in and finish setup

Open the HTTPS address and sign in. The dashboard's **Set up your archive** card lists what is still missing, each with one next step:

- Connect your storage (the vault from step 5)
- Back up your archive (step 8)
- AI, AI provider, and a local model for private documents
- Email accounts, and the encryption key for their credentials
- Notifications
- Automatic filing, which stays off until the AI has proven itself on your own documents

Sign-in starts with a password alone. Each user can opt into [two-factor authentication](../user-guide.md#optional-two-factor-authentication) in **Settings** after the server key is backed up.

For phone capture, choose between the [installable web page and the native clients](mobile.md). The web page uses a browser session. The native clients use a separate upload-only token per device.

## 8. Turn on nightly backups

Create the restic repositories, `/etc/docuhive/backup.env` and the password file, install the systemd timer and run one backup by hand. See [Nightly backups](operations.md#nightly-backups). The dashboard warns you when the last good backup is more than 48 hours old.

## 9. Check it end to end

1. Upload a scanned letter on **Upload** and wait for **Stored**.
2. Find it on **Search** by a word from its text.
3. Open it and check its preview and details.
4. Run the [NAS outage drill](../../deploy/drills/nas-down.md) and the other [drills](../../deploy/drills/README.md) before you rely on it.

Then read the [user guide](../user-guide.md). Upgrades are in [Upgrade and roll back](operations.md#upgrade-and-roll-back).

## When something goes wrong

| What you see | What to do |
| --- | --- |
| `make up` says a variable is missing | A required line in `.env.production` is empty; the message names it. |
| A container refuses to start, saying a path does not exist | The NAS or an SSD folder is not mounted or not created. DocuHive never creates missing host paths. |
| Sign-in works on the host but not on the phone | `DOCUHIVE_PUBLIC_URL` is not exactly the `https://…ts.net` address. |
| Uploads end in **Quarantine** with "Text recognition failed" | Check the OCR worker's logs: `make logs PROD_ENV=.env.production`. |
| AI or mail settings are ignored | They are in the wrong file. They go in `app.env`, not `.env.production`. Restart with `make up`. |
| "No AI provider is reachable yet" with Ollama running | `DOCUHIVE_AI_OLLAMA_HOST` points at `localhost`; use the Ollama machine's address. |
