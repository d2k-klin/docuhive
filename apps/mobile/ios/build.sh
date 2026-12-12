#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
version=$(awk -F '"' '/^version = /{print $2; exit}' ../../../pyproject.toml)
code=$(echo "$version" | awk -F. '{ print $1*1000000 + $2*1000 + $3 }')
code=$((code + 1))
out="$PWD/../build"
settings=(-project DocuHive.xcodeproj -scheme DocuHive -configuration Release
    -derivedDataPath "$out/DerivedData" MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="$code")
if [[ "${1:-device}" == simulator ]]; then
    xcodebuild "${settings[@]}" -destination 'generic/platform=iOS Simulator' build
    exit
fi
# Use the team's project setting by default. Allow a local override outside git.
if [[ -n "${APPLE_TEAM_ID:-}" ]]; then
    if [[ ! "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]]; then
        echo "Check your Apple Developer team ID." >&2
        exit 1
    fi
    settings+=(DEVELOPMENT_TEAM="$APPLE_TEAM_ID")
fi
xcodebuild "${settings[@]}" -destination 'generic/platform=iOS' \
    -archivePath "$out/DocuHive.xcarchive" archive
cat > "$out/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>method</key><string>release-testing</string>
<key>signingStyle</key><string>automatic</string>
<key>destination</key><string>export</string>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$out/DocuHive.xcarchive" \
    -exportOptionsPlist "$out/ExportOptions.plist" -exportPath "$out/ios"
shasum -a 256 "$out"/ios/*.ipa
