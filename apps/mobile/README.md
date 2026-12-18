# DocuHive mobile capture

**Overview.** Scan paper or pick a local image or PDF. Review the draft, then send it over Wi-Fi to one paired DocuHive server. The Android and iPhone apps install from signed files. Neither build publishes to a store.

## What's here

| Path | What it is |
| --- | --- |
| [android/](android/) | Android 13+ camera, perspective editor, file picker, secure pairing and APK build |
| [ios/](ios/) | iPhone running iOS 17+, VisionKit document scanner, photo and file pickers, Xcode project and IPA export |
| [pair.py](pair.py) | Export the LAN address and the public certificate of your local authority |
| [tests/](tests/) | Network-free tests of the address policy, request framing and upload receipts |

## Install the app

- **Android** — Download the APK and its `.sha256` file from the [1.0.1 release](https://github.com/d2k-klin/docuhive/releases/tag/v1.0.1), or use a signed build from `apps/mobile/build/`. Verify the digest with `shasum -a 256 -c DocuHive-1.0.1-1000003.apk.sha256` in the download directory and transfer the APK over USB. Open the APK in Files. If asked, allow installation from Files just for this install, then turn the permission off. Keep Play Protect enabled. Updates need the same signing key.
- **iPhone** — This release supplies source and [build instructions](ios/README.md). The builder registers your device and exports a signed IPA using [Apple ad hoc distribution](https://developer.apple.com/help/account/provisioning-profiles/create-an-ad-hoc-provisioning-profile/). Install the file on the registered device over USB with Apple Configurator or Xcode. Rebuild before provisioning expires. A simulator build cannot be installed on a phone.

The Android release signing certificate has SHA-256 fingerprint `ef4fb1b22505d2df72f7baca723f3ff024b4958db76cb29923beedc864678967`. Check it with Android SDK Build Tools using `apksigner verify --print-certs DocuHive-1.0.1-1000003.apk`.

See the platform folders for builder instructions. The iPhone simulator build has been tested. Signed iPhone export and real-device validation are pending.

## Prepare the server

Version 1.0.1 (build 1000003) requires DocuHive 0.11.0 or a compatible server with both [mobile routes](../../docs/shared/contracts.md#native-capture-receipts). Follow the [operations guide](../../docs/setup/operations.md) for a backup, matching API and worker images, database upgrades and health checks. Use a persistent, protected `DOCUHIVE_SECRET_KEY` of at least 32 random bytes. Preserve the existing key on upgrades. The apps keep drafts if the server is too old or cannot issue a receipt.

## Choose the HTTPS listener

The standard web and mobile LAN setup below uses port 443. For a dedicated
mobile listener, build **1000003** also accepts a profile explicitly specifying
port 8443. Use the [host-only Caddy instructions](../../deploy/lan/README.md)
and keep the existing browser address. Export the public root from that
listener on the host. For example, with Caddy's `XDG_DATA_HOME` set in the shell,

```sh
mkdir -p tmp/mobile
make mobile-qr ADDRESS=192.168.1.20 HTTPS_PORT=8443 \
  CERT="$XDG_DATA_HOME/caddy/pki/authorities/local/root.crt" \
  QR=tmp/mobile/mobile-only.png > tmp/mobile/docuhive-lan.json
```

Continue with step 3 below. Check the port as well as the IP and fingerprint.
Build 11001 always uses 443. Upgrade to the signed 1.0.1 APK for a listener on
8443. Verify that file with its own matching checksum and the same signer.

## Pair on your own network

1. Reserve a private IPv4 address for the server on the same subnet as your phone. Follow the [LAN setup](../../docs/setup/local-network.md) with the **number** as `DOCUHIVE_LAN_HOST` and `https://` followed by that number as `DOCUHIVE_PUBLIC_URL`. Bind the LAN proxy to this interface with `DOCUHIVE_LAN_BIND`. Restrict access to your subnet at the firewall. Keep router forwarding off. If the existing proxy uses a hostname, switching its address also changes browser sign-in URLs. Plan that change first.
2. On the trusted DocuHive host, export the public root directly from the running proxy. Replace the sample IP with the server’s address. The apps do their own certificate verification. Skip the browser guide’s HTTP certificate download and system trust changes for these apps.

```sh
mkdir -p tmp/mobile
docker compose --env-file .env.production -f deploy/compose.yml -f deploy/compose.lan.yml \
  cp lan:/data/caddy/pki/authorities/local/root.crt tmp/mobile/root.crt
make mobile-qr ADDRESS=192.168.1.20 CERT=tmp/mobile/root.crt QR=tmp/mobile/pair.png > tmp/mobile/docuhive-lan.json
```

3. Display the new PNG on the trusted host and choose **Scan pairing QR**. Use a new PNG filename for each export. For file pairing, transfer only `docuhive-lan.json` over USB and choose **Pair with DocuHive**. The JSON-only command is `make mobile-pair ADDRESS=192.168.1.20 CERT=tmp/mobile/root.crt > tmp/mobile/docuhive-lan.json`. Both formats contain only the private address, optional HTTPS port and public root. Keep the token separate.
4. In DocuHive’s **API tokens**, issue a separate token for this phone with **Upload documents** alone. Compare the entire fingerprint and IP against the trusted host before entering the token. Stop on any mismatch. The app checks token format. The server enforces the scopes. Saving the connection does not test the credentials.
5. Scan a test page and confirm the token prefix and destination before upload. Grant local network access when prompted. Verify the resulting document in DocuHive before clearing the local draft. If a phone goes missing, revoke its token immediately. Forgetting the connection only removes the phone’s stored credentials.

## Capture, queue and verify

1. Scan paper or pick a local file. Android suggests corners on high-contrast backgrounds. Drag them to correct the page or reset the crop. iPhone uses the system scanner. Review, rotate and reorder before queuing. Blur, glare and similar-page warnings are estimates for images only. Check the originals yourself. The app never removes a suspected repeat.
2. In **Document details**, optionally enter a title, an enabled category ID from the server, and comma-separated tags. For images, set the expected page count to warn about missing pages. This number stays local. Existing duplicates keep their metadata and visibility.
3. Start another draft to keep scanning offline. Pair before using **Queue for later**. Queuing fixes the page order and binds the upload to the chosen server, certificate and token. Use **Drafts, queue and history** and **Send queue** while on that Wi-Fi. Keep the app open. Retry failed uploads individually or send the queue again. Check the account before deliberately requeuing for a different connection.
4. Choose **Refresh storage status** after intake. The server handles OCR, classification, document deduplication and archiving. An exact duplicate may already be stored, in processing, quarantined or in the trash. A new picture of the same sheet can have different bytes. Resolve quarantine or restore from trash in DocuHive, then refresh. Request a new receipt if the old token was replaced.
5. **Verify and clear local copy** asks for a fresh storage check. The server requires a stored document outside the trash, an available vault, a nonempty archive PDF and an original matching the upload hash. The phone matches the receipt and ordered local bytes. Pending, linked-only, unverified and failed checks keep the files. Verification does not wait for optional AI classification. A local history entry with details and last status remains after clearing.

## Privacy and limits

Choose **Enable biometric app lock** to require device authentication when returning to the app. A device passcode or screen lock can also unlock it. Keep originals until you have checked the archive and your backup.

- One draft holds up to 20 images or one PDF, up to 50 MiB total, subject to the server’s lower limit. Images become JPEGs with a maximum 2400-pixel long edge. PDFs keep their bytes, including any embedded metadata. Choose files already on the device. System photo and file providers may otherwise fetch originals from their own cloud services.
- Uploads use `POST /api/upload/mobile` for one private document and `POST /api/upload/mobile/status` to check its receipt. The upload-only token cannot browse the archive.
- Only a numeric RFC 1918 destination on the phone’s directly connected Wi-Fi subnet is accepted. HTTPS uses the paired port (443 by default, or 8443), the imported authority and the server IP identity. No redirects, cellular fallback, remote hostnames, background retries, advertising or analytics. Check Wi-Fi, local network permission and the certificate if a send fails. Use the paired network only. A different subnet or replacement root requires fresh pairing.
- Transfers are local. Server-side processing follows the server’s configuration. Select local-only AI there if document content must also stay local after intake. Use a device passcode and keep the OS updated. Drafts remain in private app storage excluded from normal backups. Uninstalling or losing the phone may lose them.

## Extending

Keep pairing and upload rules aligned on both platforms. Run `make mobile-test` with `JAVA_HOME` set and test both signed builds with synthetic files before use. Verify offline refusal, Wi-Fi loss during transfer, wrong certificate and wrong IP, redirects, expired tokens, restart, duplicate submission, rotation and page order. Confirm that a real DocuHive worker reads and stores the result. Physical Wi-Fi, camera quality and vault acceptance still need real devices.
