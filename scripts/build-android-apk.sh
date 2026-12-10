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
VITE_STANDALONE_ANDROID=true VITE_DISABLE_GOOGLE_DRIVE=true npm run build

# Keep the generated native project and its dependencies outside the web checkout.
cd "$stage"
npm init -y >/dev/null
npm install --save-exact @capacitor/cli@7.0.0 @capacitor/core@7.0.0 @capacitor/android@7.0.0
cp -R "$repo_root/dist" "$stage/dist"
npx --no-install cap init "Auto Assembler" com.autoassembler.studio --web-dir dist
npx --no-install cap add android
cd android
./gradlew --no-daemon assembleDebug

install -m 0644 app/build/outputs/apk/debug/app-debug.apk "$output_dir/auto-assembler-debug.apk"
(
  cd "$output_dir"
  sha256sum auto-assembler-debug.apk > auto-assembler-debug.apk.sha256
)
