# User guide

How to use DocuHive day to day: adding documents, finding them, correcting what the AI set, asking questions and keeping track of deadlines. To set DocuHive up, see the [installation guide](setup/installation.md). What each feature does, and how far along it is, is in [features](FEATURES.md).

## Try the renewal example

The [90-second tour](video.mp4) uses a fictional home insurance policy. To follow along, use a test page containing “Home insurance renews on 15 April 2027” and a made-up sender.

1. Choose **Upload** or [capture the page on your phone](setup/mobile.md). Wait for **Stored**.
2. Open the document. Check the date against the PDF, then change its title to “Home insurance renewal”. Try **Undo** and save the title again.
3. In **Notes**, add “Check coverage for the new bike”. Search for “bike” and follow **Match in notes**.
4. If [AI is configured](setup/ai-providers.md), open **Ask** and enter “When does my home insurance renew?” Open the cited document to verify the answer. Without AI, use **Search** to find “insurance” and read the letter.
5. Check **Reminders** after date extraction. The video shows an alert seven days before renewal. Your schedule depends on the document type and [notification settings](setup/notifications.md#reminders).

## Signing in

Your administrator creates your account; there is no sign-up page. Sign in with your user name and password.

**Settings** shows who you are signed in as. Changing your password there signs you out on every device, phones included, and cancels your API tokens. Sign in again with the new password.

## Optional two-factor authentication

Your password works on its own until you turn on a second sign-in step. Each person chooses separately.

1. Open **Settings → Two-factor authentication → Set up authenticator** and confirm your password.
2. Scan the QR code in your authenticator app or choose **Enter a key instead**. Finish within ten minutes in the same browser.
3. Save the eight recovery codes somewhere private and separate from your phone. You see them only during setup. Confirm that you saved them and enter the current six-digit code.
4. Choose **Enable two-factor authentication**. Other browsers sign out. Your API tokens keep working.

At your next login, enter your password first. Then use a fresh authenticator code or one recovery code. Each recovery code works once. If your app just used a code, wait for the next one. Check that the time on your phone is set automatically.

To turn it off, open the same setting, confirm your password and supply a fresh code. To replace a lost phone, use one recovery code to sign in and a different one to turn off the old authenticator. Set up the new one and save the new recovery codes. Changing a password alone does not remove this protection.

## Live progress

The **Dashboard** shows work in progress. While this page is open and active, counts refresh about every ten seconds during processing and every minute when idle.

- **Mail** counts messages checked out of newly discovered candidates. The total can grow when the next batch arrives. The number scanned also includes mail seen before. Skipped messages count as checked. An import can produce several documents. Open **Manage imports** for each mailbox, its filters and pause controls. After scanning ends, **Finishing checks** means messages remain in the queue.
- **Reading files and OCR**, **Sorting documents**, **Extracting details** and **Updating search** count finished tasks out of active tasks and those finished in the last 24 hours. Some files skip a stage. A finished task may still need a decision in **Review** or a password in **Quarantine**.
- **Verified originals** counts visible files matching the last verified backup by ID and checksum. The time shown is the snapshot verification time. A new local file stays outside that count until the host verifies another backup. Without a verified inventory, the bar stays hidden.

## Your dashboard

Choose **Dashboard** or the DocuHive logo to return home. On a phone, open the menu at the top right to reach all pages, pinned views and plugins.

- **Search documents** opens the results for your words. **Upload** adds a file.
- **Set up your archive** shows required steps and warnings first. Choose **All checks** for optional settings and completed steps. The progress bar counts required steps only.
- **Archive activity** counts stored documents you can see, including shared files. The chart uses the day each file was added in your time zone, even when the document itself is years older. Moving a document to trash removes it from the chart.
- **Processing** and **Quarantine** count your own files. Select a count to see what’s waiting or retry a file.
- **Recently added** opens any of the four latest stored documents. **View all** opens the document list.

## Who sees what

Every document has an owner: the person who added it.

- **Visible to the household**. Everyone in the household can find, read and download it, and ask about it. Only the owner can edit it, share it or move it to the trash.
- **Only the owner**: nobody else sees it, administrators included. It doesn't show up in their lists, searches, answers or reminders.

Browser capture shares with the household by default. New uploads from the native capture apps are private. A duplicate keeps its existing visibility. To change visibility, open **Details** on the document page. Health and identity documents are only ever read by a local AI model, never a cloud one, whatever the sharing setting.

## Adding documents

| Way in | Where | Good for |
| --- | --- | --- |
| Upload | **Upload** | Files on your computer: PDFs, photos, Office files, emails (`.eml`) and HTML |
| Phone browser | **On your phone** shows a QR code: scan it, sign in, add **Capture** to the home screen | Photographing paper or uploading files from the phone, several pages as one document, also offline; see [capture](setup/mobile.md) |
| Native scanner | [Android and iPhone](../apps/mobile/README.md) | Keep drafts offline, pair with your home server and verify storage before clearing a local copy |
| Scanner folder | `consume/<your user name>/` on the NAS | A scanner that saves to a network folder; see [scanner folder](setup/mobile.md#scanner-folder) |
| Email | **Sources** | Invoices and statements arriving by mail: enter your address and an app password, see [email accounts](setup/mail-accounts.md) |
| Scripts and Shortcuts | **API tokens** | Uploads from other tools; see [token upload](setup/mobile.md#personal-token-upload) |
| Folders you already have | **Linked folders** (administrators) | Years of documents on the NAS: DocuHive reads and analyses them **where they are** and never moves, renames or changes them; new files are picked up every few minutes |

On **Upload**, drop files on the page or choose them, and optionally set a category and tags. Your choices are locked against the AI. Each file then shows its progress, from **Saved locally · queued for sync** and **Reading text…** to **Stored**. Scans can take several seconds per page.

If you run DocuHive on a laptop, new files wait on its local disk while the vault is unavailable. You can close the browser. The worker resumes automatically once the laptop is awake and the same storage is writable. Keep your originals until you see **Stored**.

To import only email attachments smaller than 5 MB, open **Sources → Mailboxes → Attachment filter**, enter **5** and choose **Save filter**. The limit applies to each file in new mail and history imports. See [email filters](setup/mail-accounts.md#5-connect-and-choose-what-to-import) for details.

For older mail, open **Sources → Import existing attachments**. Choose a start and end date or use **Before earliest import**. Check the dates and choose **Import attachments**. You can repeat this whenever you need another period.

Three outcomes need you:

- **A file you already have** is recognised by its content and not stored twice. **Already in your archive** links to the existing document.
- **A file DocuHive can't take at all**, such as an empty file, an unsupported type or one over the size limit, is refused straight away with the reason. Nothing is stored; upload a corrected file.
- **A file that fails while being read**, such as an encrypted or damaged PDF or a scan with no readable text, goes to **Quarantine** with the reason. Nothing is lost. **Retry** helps when the failure was temporary, such as a timeout. For an encrypted or damaged file, upload a corrected copy instead. If a retry fails again, ask your administrator to check the logs.

Your original file is always kept unchanged. DocuHive stores a searchable PDF copy next to it. For a file in a linked folder, the original simply stays in that folder; if it is moved or deleted there, **Linked folders** lists it as missing and the searchable copy stays.

**Where it came from.** A document's page lists how it arrived (browser, phone, email, scanner folder, linked folder, script or plugin), who sent it and from which device, the mailbox, sender and subject of an email, the folder and path of a file, and when the file itself was last changed. The same is written into the document's `meta.json` on the NAS.

**Without DocuHive.** Everything is in the vault on your NAS as ordinary files: every document as a PDF under `library/<category>/<year>/`, and per document its original, the searchable PDF and `meta.json` with all it knows. `README.txt` at the top of the vault explains the folders.

## Finding documents

- **Documents** lists everything you can see, newest first. Filter by category, type, tag and date range.
- **Search** finds documents by their words, with German and English word forms and small typos, and by their meaning. Matching passages are highlighted.
- **Saved views** keep a filter you use often, such as "Unpaid invoices" or "Car", in the sidebar. **Export** downloads a view's documents as one ZIP file with their PDFs and a spreadsheet (CSV) of their details.

## A document's page

The page shows the PDF preview, the **Details** and the **History**. **Original** downloads the file as it arrived; **PDF** downloads the searchable copy.

### Who set each detail

Each detail shows who set it:

- **The AI**: the badge shows how sure it was. Click the badge for **How was this made?**: the model, the instructions it got, its answer and any retries.
- **Set manually**: a person set it, and the AI will never change it.

### Correcting details

1. Choose **Edit**.
2. Change the title, date, category, type, sender, language or tags, then choose **Save**.
3. Your changes are locked against the AI. To empty a field, clear it and save.
4. To hand a field back to the AI, choose **Let the AI manage this again**.

**Details found in the document** lists what the AI extracted, such as amounts, due dates, contract terms and policy numbers. Amounts and dates are checked before they are shown.

Select **Undo** after saving a metadata change. You can also open **History** later and undo the most recent eligible edit, including after a reload. This restores previous values, sharing and AI locks. Undoing a bulk edit restores each document separately. DocuHive skips locked or changed documents and files you no longer own. Older changes recorded before undo was added have no saved lock state.

### Notes

Choose **New note** on a document, type your text and select **Add note**. The newest note appears first. Owners can edit or delete notes. Deletion is permanent. Each document can have up to 50 notes of 4,000 characters each.

Anyone who can open the document in the archive can read and search its notes. Search for text from a note and choose **Match in notes** to jump to it. Notes are included in vault metadata. They do not change the original or PDF.

### Trash

**Move to trash** hides the document from lists, searches and answers. **Trash** lists everything you deleted; choose **Restore** to bring a document back with its files. Documents in the trash keep their files, and there is no way yet to remove one for good.

## Editing many documents at once

On **Documents**, tick the documents, or **Select all on this page**. An edit bar appears: choose a category, a tag to add or a tag to remove, then **Apply to … documents**. Each change is recorded in every document's history and locked against the AI.

Choose **Undo** in the confirmation to reverse a batch. If another edit or a hold prevents a change, DocuHive reports how many documents it skipped. After the confirmation closes, open an individual document’s **History** to check whether its most recent edit can still be undone.

## Filing inbox

Open **Documents → Filing inbox** to see stored documents missing a document date, sender, category or type. Each row lists the gaps. To focus on mail, set **Source** to **Email** and choose **Save this view**. This pins a private view that runs the filters each time you open it. Correct the details on a document and reopen the view to see what remains.

**All filing states** also offers individual filters such as **Missing date** and **No tags**. Tags are optional. A document with the four main fields filled in leaves the inbox even if you have never tagged it. An upload date does not count as a document date. Year in review links to undated files across all years so you can check dates before relying on its monthly chart.

## The review queue

When the AI isn't sure, or wants to add a tag or sender you don't have yet, it asks instead of guessing. **Review** lists those suggestions per document. Accept or reject each one, or choose **Accept all** or **Reject all**. Accepted values are locked like your own edits.

Until the AI has proven itself on your own documents, all its suggestions wait here. Your administrator can switch on automatic filing for confident suggestions.

## Tidying names

**Vocabulary** lists your tags and senders. Administrators can **Rename** one everywhere, or **Merge** a duplicate, such as "Stadtwerke" and "Stadtwerke GmbH", into one; documents, saved views and knowledge bases follow. Categories and document types come from the taxonomy file, not this page.

**Custom fields** add details DocuHive doesn't know about, such as a licence plate or a warranty end date. The AI fills them like the built-in ones; a date field can create reminders.

**Duplicates** lists documents that are probably the same thing arriving twice, such as an emailed PDF and a paper scan of it. Open both to compare, or choose **Not a duplicate**.

## Asking questions

**Ask** answers questions about your documents in plain language, such as "How much did we pay for electricity in 2025?" or "When can I cancel the gym contract?".

- Every answer links to the documents it used. Open them to check.
- Totals are calculated from the stored amounts, per currency, not estimated by the AI.
- If nothing matches, it says so instead of making something up.

Limit a question to part of your archive with a **knowledge base**: a named set of documents, such as by category, sender, dates or tags, made on **Knowledge bases**. **Analyses** keeps questions you want to re-run as new documents arrive.

Answers only use documents you are allowed to see.

### Monthly expenses and schedules

Ask “Show my monthly expenses this year” for a local breakdown of dated, stored invoices and receipts. Each row keeps its currency and links to the source documents. Use the filing inbox to review missing dates. Totals can be incomplete, and an invoice alone does not establish payment.

Use the trash icon beside a chat to delete that conversation after confirmation. Documents and saved analyses stay in your archive.

In **Analyses**, choose a saved question and select **Schedule report**. In **Reminders**, select **Schedule reminder** for a personal task. Choose a future start in the displayed time zone. Runs can be once, daily, weekly or monthly. A monthly date falls on the last day of a shorter month and returns to the chosen day when available. After downtime DocuHive catches up once. Cancel a schedule to stop future runs.

A report replaces the latest result for its saved question and uses the same AI and privacy settings as a manual run. Personal reminders appear on the Reminders page when due and go to enabled [notification channels](setup/notifications.md).

### Voice in Ask

Open **Ask → Voice** (microphone on small screens) using localhost or HTTPS. Choose your spoken language. On browsers with [on-device speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API), select **Download language** if prompted. After the pack is ready, select a mode and allow microphone access.

- **Talk** sends one final transcript and reads the completed answer aloud. Choose **Talk** again for a follow-up in the same conversation. Check amounts against the on-screen sources.
- **Dictate** adds speech to your draft. Correct names or numbers before pressing **Send**.
- **Read aloud** plays a completed answer, including a typed question’s answer. **Stop reading** or Escape stops playback. Escape also cancels listening.

Audio stays on your device. Your sent transcript follows the same history and model routing as typed text. Choose **Local only** before speaking if the text must also stay local. DocuHive never silently switches to online speech recognition or a remote voice. If a browser lacks support, try a recent Chrome version or type instead. If playback is unavailable, install a system voice in the selected language. Local speech is optional and requires no separate provider key.

## Deadlines and reminders

**Reminders** lists deadlines found in your documents: due dates, contract ends, notice periods and renewals. Mark one **Done** or **Dismiss** it.

- **Notifications** sends them to your phone or by email; see [notifications](setup/notifications.md).
- **In your calendar** gives a private address your calendar app can subscribe to, with a token that has only the **Calendar feed only** scope.

## Connecting other tools

**API tokens** creates personal tokens for scripts and other tools. Give each token only what it needs, such as upload only, calendar feed only, or read one knowledge base. Treat a token like a password, and delete it when you stop using it.

## Locked documents, identities and sharing by link

- **Locked documents.** An issued invoice, a closed tax period or a letter you sent is locked: nobody can change or delete it, you included. The document page says why and until when. Only an administrator can lift a lock, and must give a reason, which stays in the history.
- **Identities.** Under **Settings → Identities**, enter yourself, your household or your business once: name, address, tax number, bank account, and optionally a mail server to send from. Plugins use it for letters and invoices.
- **Share by link.** On a document's page, **Share by link** gives a read-only link for seven days, for someone without an account, such as your tax advisor. Every view is recorded in the document's history. An administrator must switch this on (`DOCUHIVE_GUEST_LINKS=true`), and it only helps if that person can reach your DocuHive.

## For administrators

- **Storage health** shows which storage the archive uses: its location, whether it is a network share or a local disk (on Linux, where that can be told), its vault ID, the number of documents and the free space. It also shows uploads waiting in local staging, a check that every document's files are complete and unchanged, and when the last backup ran. **Change storage** picks the vault folder on a mounted share or disk: an empty folder while the archive has no documents, or the archive's own vault at a new place. It never moves or deletes anything. It appears when the server mounts a storage folder for it (see the installation guide).
- **Plugins** (Settings → Plugins) has a **Marketplace** of the plugins that come with DocuHive: tax and bookkeeping, contracts, bank statements, official letters, health claims, home and craftsmen, inventory, rentals, school letters, and an import from Paperless-ngx. Filter by who it is for, read what each may do, and install it with one click; it starts within seconds, no restart. Switch plugins off or remove them under **Installed**; their documents and data stay. See the [plugins guide](../plugins-example/README.md).
- The dashboard's **Set up your archive** card lists anything still missing.
- Accounts and recovery are server commands; see the [operations guide](setup/operations.md).

## Not there yet

- **Similar documents** and **Re-run AI** on the document page: built, but not yet shown there.
- Removing a document from the trash for good.
- Letting other AI agents use your knowledge bases (MCP).

## Choose your categories

Open **Documents → Categories** (the Vocabulary page). An administrator can select the predefined categories used by the whole archive and add custom ones. Give a custom category a name and, optionally, a parent and a description of what belongs there. **Local AI only** keeps documents in that category on local models.

Choose **Save category choices** after changing the selection. These choices appear in upload and edit controls and are used by the next AI analysis. Existing documents keep their categories, and disabling a category preserves its local-only privacy rule. **Other** remains available for documents that do not fit your chosen categories.

## Follow AI analysis

Uploaded documents, the document list and each document's **AI analysis** panel show real progress: queued, categorising, extracting details, making searchable, completed, or needing attention. An analysis waiting for a budget reset or retry says so.

A suggested category is not an applied category. **Completed · needs review** means analysis finished and your decision is needed; accept the category suggestion on the document page. Your existing automatic-filing policy still applies. Open a run in AI history to see how the result was produced.

## Group documents by category and period

On **Documents**, choose a category such as **Finance**, then **Last month** or **Last quarter**. Categories include their subcategories. These shortcuts select the previous complete calendar month or quarter. You can also set exact From and To dates.

Dates use the date printed on the document. If it has no document date, the upload date is used instead, including the whole final day of the range. A document without a printed date is labelled **Upload date** in the list.

Choose **Save this view** to pin the selected category and date range to the sidebar. Saved dates stay fixed; choose a new period when you want a different month or quarter. Saving a view does not move, copy or change documents.

## Year in review

Choose **Refresh review** to recalculate the current year selection after an import or a date correction. Your typed highlights and wording stay in the editor. Download the updated slides again to replace an older export.

Open **Workspace → Year in review** and choose a year. A short presentation is
ready to preview, with a cover, archive totals, a monthly chart and a toast to
the year ahead. You can also create a presentation with just your highlights.

- **Check the numbers.** The review counts stored documents you can see, including
  shared files. It excludes trash and files still being processed. It uses the
  document date, falling back to the filing date in your time zone for undated
  files. Page totals include known page counts only. The comparison covers the
  same period last year, through today for the current year.
- **Choose your milestones.** A title or the first 4,096 characters of locally
  extracted text can suggest a home or car purchase, a loan payoff, a new job
  or a completed course. The rules look for English and German wording on dated
  documents and show up to three sources per kind of event. A contract might
  belong to someone else or never have taken effect. Open a source, check the
  event and year, then tick the box to include it. Edit the wording as needed.
- **Add personal highlights.** Enter up to five short lines. Each gets a slide.
  Turn on **Include Mr.D** to add the mascot to the opening and closing slides.
  Changes stay in this tab and clear when you leave or switch years.
- **Present or save.** Use **Present**, the arrow keys and Escape. **Download
  slides** saves a single HTML file. Open it offline, scroll through the slides
  or use the browser’s Print command to save a PDF with backgrounds enabled.

The deck contains the statistics and the words you include. Source links,
document titles and unselected suggestions stay in the editor. Review your
own text before sharing. Anyone with the file can view it.
