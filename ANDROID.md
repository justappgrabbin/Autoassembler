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

The Android build includes the existing Google Drive integration and Firebase
configuration. The integration uses the web app’s Google sign-in flow. Google
may block sign-in inside a WebView. If the Android file picker offers Drive,
you can select Drive files through the existing upload control. The hosted web
app also supports direct Drive browsing and imports.

Model-assisted requests and Express endpoints such as sandbox test execution
require a web/server deployment.
