#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
sdk="$(printenv ANDROID_HOME || echo "$HOME/Library/Android/sdk")"
tools="$sdk/build-tools/37.0.0"
platform="$sdk/platforms/android-37.0/android.jar"
export PATH="$JAVA_HOME/bin:$tools:$PATH"
version=$(awk -F '"' '/^version = /{print $2; exit}' ../../../pyproject.toml)
code=$(echo "$version" | awk -F. '{ print $1*1000000 + $2*1000 + $3 }')
mkdir -p ../build
qr=../build/core-3.5.4.jar
if [[ ! -f "$qr" ]]; then
    curl -fsSL "https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.4/core-3.5.4.jar" -o "$qr"
fi
echo "71de5d89341b5fcf5dd89da7f44e84d825d0e084cdf3ec77c9abe26b0f0ceb13  $qr" | shasum -a 256 -c -
code=$((code + 1))
work=$(mktemp -d ../build/android.XXXXXX)
mkdir -p "$work/res/drawable" "$work/classes"
cp icon.xml "$work/res/drawable/"
aapt2 compile --dir "$work/res" -o "$work/icons.zip"
aapt2 link -I "$platform" --manifest AndroidManifest.xml --version-name "$version" \
    --version-code "$code" -o "$work/base.apk" "$work/icons.zip"
javac --release 17 -encoding UTF-8 -classpath "$platform:$qr" -d "$work/classes" ./*.java
jar cf "$work/classes.jar" -C "$work/classes" .
d8 --release --min-api 33 --lib "$platform" --output "$work" "$work/classes.jar" "$qr"
(cd "$work" && zip -q base.apk classes.dex)
zipalign -f 4 "$work/base.apk" "$work/aligned.apk"
if [[ -z "$(printenv DOCUHIVE_KEYSTORE || true)" ]]; then
    echo "Compiled. Set DOCUHIVE_KEYSTORE to your private signing key file to sign." >&2
    exit 1
fi
apk="../build/DocuHive-$version-$code.apk"
apksigner sign --ks "$DOCUHIVE_KEYSTORE" --ks-pass stdin --v4-signing-enabled false \
    --out "$apk" "$work/aligned.apk"
apksigner verify --verbose --print-certs "$apk"
(cd ../build && shasum -a 256 "$(basename "$apk")" | tee "$(basename "$apk").sha256")
