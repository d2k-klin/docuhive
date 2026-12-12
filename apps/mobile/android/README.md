# Android capture

**Overview.** Native Android app using platform camera, graphics and network APIs. Pairing QR codes use the bundled [ZXing Core library](../../../THIRD_PARTY.md#android-capture). Scanning works offline without Play Services.

## What's here

| Path | What it is |
| --- | --- |
| [AndroidManifest.xml](AndroidManifest.xml), [icon.xml](icon.xml) | Permissions, activities and launcher artwork |
| [Main.java](Main.java), [Scanner.java](Scanner.java), [Crop.java](Crop.java) | Capture, review, app lock and adjustable perspective correction |
| [Quality.java](Quality.java), [Inspect.java](Inspect.java) | Page corners, scan warnings, visual similarity and QR decoding |
| [Draft.java](Draft.java) | Private draft files, atomic queue updates, ordered checksums and history |
| [Policy.java](Policy.java), [Pairing.java](Pairing.java), [Upload.java](Upload.java) | Subnet policy, Android Keystore encryption, certificate validation and Wi-Fi-bound multipart uploads |
| [build.sh](build.sh) | SDK build, signing and signature verification |

## Build

Set `JAVA_HOME` to a JDK supporting Java 17 compilation and `ANDROID_HOME` to the SDK root. Install Android platform 37.0 and Build Tools 37.0.0. The build uses the SDK’s AAPT2, D8, zipalign and apksigner directly. The version comes from the repository’s pyproject.toml. The first build fetches ZXing Core from Maven Central. Every build checks its SHA-256 digest before compilation.

For a **new distribution only**, create a password-protected RSA signing key outside the checkout with `keytool -genkeypair -storetype PKCS12 -alias capture -keyalg RSA -keysize 4096 -validity 10950 -keystore /private/path/capture-release.p12`. Store the password in a password manager and keep an encrypted offline backup of the key. Losing it prevents updates to installed copies.

For an existing distribution use the original key. From the repository root, set `DOCUHIVE_KEYSTORE` to the absolute path and run `make mobile-android`. Provide the password on standard input from a secret manager. On macOS, if you store your signing password in Keychain, you can pipe it directly to the build. Adjust the example paths and item names for your machine.

```sh
export DOCUHIVE_KEYSTORE="$HOME/Library/Application Support/DocuHive/capture-release.p12"
security find-generic-password -a capture -s eu.docuhive.capture.signing -w | make mobile-android
```

Compare the printed signer fingerprint before distributing the APK. Never include a key, password or pairing file with a release.

## Extending

Run the [policy checks](../tests/) and test a signed APK with a camera and the [Android local network permission](https://developer.android.com/privacy-and-security/local-network-permission) both allowed and denied.
