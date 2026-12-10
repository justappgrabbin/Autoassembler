#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
output_dir="${APK_OUTPUT_DIR:-$repo_root/artifacts}"
mkdir -p "$output_dir"
output_dir="$(cd "$output_dir" && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT

cd "$repo_root"
if [[ -f package-lock.json ]]; then
  npm ci
else
  npm install --no-package-lock
fi
VITE_STANDALONE_ANDROID=true npm run build

# Keep the generated native project and its dependencies outside the web checkout.
cd "$stage"
npm init -y >/dev/null
npm install --save-exact @capacitor/cli@7.0.0 @capacitor/core@7.0.0 @capacitor/android@7.0.0
cp -R "$repo_root/dist" "$stage/dist"
npx --no-install cap init "Auto Assembler" com.autoassembler.studio --web-dir dist
npx --no-install cap add android
cd android
java_dir=app/src/main/java/com/autoassembler/studio
install -m 0644 "$repo_root/scripts/android/GoogleDriveAuthPlugin.java" "$java_dir/"
install -m 0644 "$repo_root/scripts/android/MainActivity.java" "$java_dir/"
cat >> app/build.gradle <<'GRADLE'
dependencies {
    implementation 'com.google.android.gms:play-services-auth:21.3.0'
}
GRADLE
./gradlew --no-daemon assembleDebug

sdk_dir="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
apksigner="$sdk_dir/build-tools/35.0.0/apksigner"
apk="$output_dir/auto-assembler-debug.apk"
unsigned_source=app/build/outputs/apk/debug/app-debug.apk
if [[ -n "${AUTOASSEMBLER_ANDROID_KEYSTORE_BASE64:-}" ]]; then
  : "${AUTOASSEMBLER_ANDROID_KEY_ALIAS:?Missing Android signing key alias}"
  : "${AUTOASSEMBLER_ANDROID_STORE_PASSWORD:?Missing Android keystore password}"
  : "${AUTOASSEMBLER_ANDROID_KEY_PASSWORD:?Missing Android signing key password}"
  (umask 077; printf '%s' "$AUTOASSEMBLER_ANDROID_KEYSTORE_BASE64" | base64 --decode > "$stage/identity.jks")
  "$apksigner" sign --ks "$stage/identity.jks" --ks-key-alias "$AUTOASSEMBLER_ANDROID_KEY_ALIAS" \
    --ks-pass env:AUTOASSEMBLER_ANDROID_STORE_PASSWORD --key-pass env:AUTOASSEMBLER_ANDROID_KEY_PASSWORD \
    --out "$apk" "$unsigned_source"
else
  install -m 0644 "$unsigned_source" "$apk"
fi
"$apksigner" verify --print-certs "$apk" > "$output_dir/android-signing-certificate.txt"
(
  cd "$output_dir"
  sha256sum auto-assembler-debug.apk > auto-assembler-debug.apk.sha256
)
