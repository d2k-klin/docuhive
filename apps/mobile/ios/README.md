# iPhone capture

**Overview.** SwiftUI app with a [VisionKit scanner](https://developer.apple.com/documentation/visionkit/vndocumentcameraviewcontroller) and direct local HTTPS. Requires iOS 17 or newer and a Swift 6.2 or newer compiler for main-actor isolated conformances.

## What's here

| Path | What it is |
| --- | --- |
| [DocuHive.xcodeproj](DocuHive.xcodeproj/) and [Assets.xcassets](Assets.xcassets/) | Application target, permission prompts and launcher icon |
| [Capture.swift](Capture.swift), [Draft.swift](Draft.swift) | Document and QR scanners, local pickers, warnings, app lock, file-protected drafts and upload history |
| [Policy.swift](Policy.swift), [Upload.swift](Upload.swift) | Device-only Keychain, Wi-Fi binding, restricted trust anchors, receipt and ordered file verification |
| [build.sh](build.sh) | Simulator build and signed local release-testing export |

## Build

Open the project in Xcode after completing Apple’s license and first-launch setup. Select your team under Signing & Capabilities. Register the iPhone, use a unique bundle ID belonging to the team, and install the matching signing certificates with private keys and provisioning profiles. Follow [Apple’s ad hoc profile instructions](https://developer.apple.com/help/account/provisioning-profiles/create-an-ad-hoc-provisioning-profile/). Keep local team information and profiles out of git.

Use `make mobile-simulator` from the repository root for a simulator build. To export for registered devices, run `make mobile-ios`. It uses the team selected in Xcode. You can also set `APPLE_TEAM_ID` in your shell to select a team without editing the project. Xcode uses local signing assets and exports under `apps/mobile/build/ios/`. It does not submit to App Store Connect. Install with Apple Configurator or Xcode over USB.

## Extending

Run `make mobile-test` to compile the transport against macOS and check response parsing. Verify the full app on a physical iPhone, including camera access, permission denial and dropping Wi-Fi during upload. The simulator cannot validate the camera.
