# Email accounts

DocuHive reads your mailbox **read-only**, finds attachments that are real documents (invoices, contracts, statements), and archives them. It never deletes or moves your emails. Labelling imported mail is optional and off by default.

## Connect a mailbox

Open **Sources** and choose **Gmail**, **Outlook**, **iCloud Mail**, or **Other email**.
The connection guide opens automatically when you have no mailboxes.

1. **Choose your provider.** Gmail and Outlook offer their normal provider sign-in when the server is configured. Your provider password stays with Google or Microsoft.
2. **Connect securely.** If Google sign-in is unavailable, use a Google app password. iCloud and Yahoo also require app passwords; the form links to account security settings. For other providers, enter your address and password. Known servers are filled in automatically. For custom domains, enter the actual mail server under **Server settings**; DocuHive does not guess it from your domain. You can also specify a different username and the folders to watch. Connections use encrypted IMAP on port 993 by default. The login and selected folders are tested before the connection is saved.
3. **Choose dates whenever you need them.** On **Sources**, use **Import existing attachments** to select a mailbox and enter **From** and **To**. Both dates are included, so the same date in both fields checks a single day. **Last year** covers the previous calendar year. **Before earliest import** fills the dates from January 1 through the day before your earliest completed import, using the preceding year if that import started on January 1. You can edit either date before choosing **Import attachments**.
4. **Review progress.** History imports use the saved attachment rules. Previously checked messages are skipped even when dates overlap. Finish or cancel an active history import for the mailbox before starting another. Automatic sync continues on its own schedule. **Skip for now** hides the form until you choose **Import older email** or reopen Sources.

- **Gmail, iCloud and Yahoo:** use an app password, not your normal account password. Google requires 2-Step Verification before app passwords are available; some managed accounts do not allow them.
- **GMX and WEB.DE:** enable POP3/IMAP in your provider settings first.
- **Outlook, Hotmail and Live:** use Microsoft sign-in. Password-only connections are not offered for these accounts.
- **Only a few emails?** Create a dedicated folder such as `Documents` in your existing mailbox, select it under **Folders to watch**, and move or forward the mail you want to archive into it. DocuHive only reads that folder. There is no separate DocuHive email intake address.

If provider sign-in is unavailable, expand **Set up Google/Microsoft sign-in on this server** for the registration steps and your server's exact callback address. The encryption-key prerequisite also appears before you connect. These are one-time administrator tasks, described below.

## 1. Create the encryption key (once)

Mail passwords and sign-in tokens are stored encrypted. Generate a key, then add it to `.env`:

```bash
uv run docuhive mail gen-key
```
It prints the key alone; add it to `.env` as `DOCUHIVE_MAIL_TOKEN_KEY=<key>`. Keep this key safe: without it, the saved accounts can't be used and have to be connected again.

## 2. Gmail

You create your own small Google app, so that only you have access.

1. Open <https://console.cloud.google.com>, create a project, and enable the **Gmail API**.
2. Set up the **OAuth consent screen**: External, add your own address as a test user, and add the scope `https://www.googleapis.com/auth/gmail.readonly`. Add `gmail.modify` only if you want imported mails labelled.
3. **Publish the app** ("In production"). Google shows an "unverified app" warning for personal use; that is expected. In "Testing" status, access expires every 7 days.
4. Create credentials: **OAuth client ID → Web application**, with the redirect URI `<your DocuHive address>/api/sources/oauth/google/callback` (for example `https://docuhive.<tailnet>.ts.net/api/sources/oauth/google/callback`).
5. Add `DOCUHIVE_MAIL_GOOGLE_CLIENT_ID` and `DOCUHIVE_MAIL_GOOGLE_CLIENT_SECRET` to `.env`, and restart.

## 3. Outlook, Hotmail, Live (Microsoft)

1. Open <https://portal.azure.com> → **App registrations → New registration**. For a personal account, choose "Personal Microsoft accounts only".
2. Add the redirect URI (platform **Web**): `<your DocuHive address>/api/sources/oauth/microsoft/callback`.
3. Under **API permissions**, add the delegated permissions `Mail.Read`, `offline_access` and `User.Read`. Add `Mail.ReadWrite` only if you want imported mails categorised.
4. Under **Certificates & secrets**, create a client secret.
5. Add `DOCUHIVE_MAIL_MS_CLIENT_ID` and `DOCUHIVE_MAIL_MS_CLIENT_SECRET` to `.env`. Set `DOCUHIVE_MAIL_MS_TENANT=consumers` for personal accounts (the default `common` allows both personal and work accounts). Then restart.

## 4. Other providers (IMAP)

For mailboxes such as GMX, Web.de or Fastmail, create an **app password** in your provider's security settings. Then choose **Other email** in DocuHive and enter the server under **Server settings**, the port (usually 993) and the app password. Outlook.com no longer accepts IMAP passwords; use the Microsoft option instead.

## 5. Connect and choose what to import

Set **Import attachments smaller than (MB)** when you connect a mailbox, or open
**Sources → Mailboxes → Attachment filter**, enter a whole number and choose **Save filter**.
Enter **5** to skip every attachment of 5 MB or more. Smaller files in the same message
remain eligible under the other rules. DocuHive counts 1 MB as 1,048,576 bytes.
Clearing the field and saving restores the server limit (`DOCUHIVE_MAIL_MAX_ATTACHMENT_MB`,
50 MB by default). The server and upload limits always apply.

The filter covers new mail and previously unseen messages in history imports. It leaves
existing documents alone. To reconsider a skipped message, raise or clear the limit first,
then select **Import anyway** in **Email activity**. A size exclusion also prevents saving
the whole email with the excluded file inside. IMAP reads the full message to inspect its
parts, so this filter controls which files enter the archive.

After connecting:
- **Rules:** the defaults skip newsletters, promotions, small logos and inline images. Your private overlay's `mail-rules.yaml` can allow or deny specific senders.
- **Backfill:** pick a date range for older mail (for example "last 3 years"). Progress is shown, and you can pause, resume or cancel it. Running it again never imports duplicates.
- **New mail** is checked every 15 minutes (`DOCUHIVE_MAIL_SYNC_EVERY_MIN`).
- **Email activity:** shows every email that was skipped, and why. "Import anyway" imports a skipped message.

## Troubleshooting

| You see | What to do |
|---------|------------|
| "Reconnect" on an account | the sign-in expired or was revoked: click Reconnect |
| Google access expires after a week | the Google app is still in "Testing": publish it (step 2.3) |
| `redirect_uri_mismatch` | the redirect URI at Google/Microsoft must match your DocuHive address exactly, including `https` |
| Encryption key missing | complete step 1 |

## Why this flow

[Paperless-ngx](https://docs.paperless-ngx.com/usage/#incoming-mail) separates mail accounts from import rules, including folder scope and attachment filters. [Docspell](https://docspell.org/docs/webapp/scanmailbox/) separates mailbox setup from scanning. DocuHive uses the same account-and-import distinction, with a provider chooser and an explicit history range. [Papra](https://docs.papra.app/) also offers forwarding to a generated intake address; DocuHive currently connects directly to your mailbox instead.

## Why messages are skipped

**Skipped by rules** includes messages without a qualifying file, newsletters, excluded labels or senders, and attachments outside the configured size limits. Inline and referenced email graphics, common preview names and thumbnails are excluded by default. Downloaded images must have enough detail and size to plausibly contain a document. The importer also checks the detected file type and PDF page content. These checks can miss unusual artwork or exclude a small scan. Upload a genuine file directly if needed.

A mixed message can still contribute its qualifying files. DocuHive skips the raw message when it would include excluded attachments. Existing documents stay in the archive.
