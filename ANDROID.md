# Auto Assembler for Android

The **Android APK** GitHub Actions workflow builds a sideloadable debug APK and
uploads it with a SHA-256 checksum. Open the run and download the
`auto-assembler-debug` artifact. The APK uses Android debug signing. Its signing
key may change between hosted runs, so Android may require uninstalling the
previous build before installing a new one. Export any workspace data you want
to keep before uninstalling.

To build locally, use Node.js 24, JDK 21 and an Android SDK with platform and
build tools 35. Set `ANDROID_HOME` to the SDK directory and run
`bash scripts/build-android-apk.sh`. The output goes to `artifacts/` by default.

## Offline workspace edits

The APK bundles the web UI and starts in Headless mode. Import local files or a
ZIP and open **Change Requests**. Type `help` for the built-in commands for page
creation, navigation, links, and file removal.

Use `edit files` followed by a JSON array to make exact text edits across files.

```text
edit files [{"file":"src/Home.tsx","from":"Welcome","to":"Hello"},{"file":"src/theme.css","from":"#333333","to":"#222222","all":true}]
```

Use a filename, full workspace path, or piece ID. By default the old text must
occur exactly once. Set `all` to replace every literal match or use an empty
`to` to delete the matching text from a nonempty file. Include surrounding
text in `from` and `to` to insert content. Edits run in order, including
multiple edits to one file. If any step fails, the batch is discarded. An
applied batch can be reverted with **Undo** in Change Requests.

Use `preview edit files` with the same JSON array to see a line preview without
applying anything. When the workspace has a suggested app layout, this also
opens the proposed app in Live Preview. React page previews use the existing
renderer and may need internet access. To insert text at a file boundary, use `operation: "append"`
or `operation: "prepend"` alongside `file` and `to`. Include any needed newline
in `to`. A Change Requests batch that removes files asks for confirmation and
lists the files first.

Android uses Google Play services to authorize the existing Drive browser and
importer. Register an Android OAuth client in the Google Cloud project that
owns the Drive integration. Use package name `com.autoassembler.studio` and the
SHA-1 from `android-signing-certificate.txt` in the APK artifact. The Android
device needs Google Play services and an account allowed by the project's OAuth
consent settings.

Use the same signing key for future builds to keep that registration valid.
The build script accepts a base64 keystore as
`AUTOASSEMBLER_ANDROID_KEYSTORE_BASE64` with
`AUTOASSEMBLER_ANDROID_KEY_ALIAS`, `AUTOASSEMBLER_ANDROID_STORE_PASSWORD`, and
`AUTOASSEMBLER_ANDROID_KEY_PASSWORD` supplied through the environment. Supply
these through secure local environment variables or the matching GitHub Actions
secrets for trusted builds. Keep an existing installation’s signing key if you
need Android to install the new APK as an update.

Model-assisted requests and Express endpoints such as sandbox test execution
require a web/server deployment.
