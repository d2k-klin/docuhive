#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/tests
"$JAVA_HOME/bin/javac" --release 17 -d build/tests android/Policy.java android/Quality.java tests/PolicyTest.java
"$JAVA_HOME/bin/java" -ea -cp build/tests eu.docuhive.capture.PolicyTest
if [[ $(uname) == Darwin ]]; then
    xcrun swiftc -swift-version 6 -parse ios/*.swift
    xcrun swiftc -module-cache-path "$PWD/build/modules" -swift-version 6 ios/Policy.swift \
        ios/Upload.swift tests/main.swift -o build/tests/swift-policy
    build/tests/swift-policy
    plutil -lint ios/DocuHive.xcodeproj/project.pbxproj
fi
