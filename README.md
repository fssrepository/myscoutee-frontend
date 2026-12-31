# MyScoutee Frontend ⚡

MyScoutee Frontend is the AI-assisted Angular application for group-based Dating, Work
and Community experiences. Mutual priorities support meeting people; the
current development also covers work campaigns, company team building, local
services, community cases and decisions.

---

## 🌐 Live Demo

👉 [UI Prototype](https://fssrepository.github.io/myscoutee-frontend/)

The browser demo runs locally in your browser. Use an installed backend for
server accounts, provider connections and shared persistent data.

> **Demo images:** The GitHub Pages prototype uses placeholders from
> [Lorem Picsum](https://picsum.photos/) and [Random User](https://randomuser.me/documentation).
> Local and server demos use generated WebP images served from MinIO.

To update the demo, choose **Actions → Deploy GitHub Pages → Run workflow**
on `master`. GitHub builds the standalone app, publishes `gh-pages` from
`/docs` and verifies the live version and commit. GitLab's manual
`deploy:github` job uses the same branch and folder.
Generated files, including local font binaries from
`@fssrepository/myscoutee-components`, are ignored on `master`.
The site uses `/myscoutee-frontend/`, including deep-link redirects.

---

## Angular test groups

From `angular/`, run one group for a local change. Each group uses the same
Angular test environment as the full suite and leaves the Sonar reports intact.

| Command | Scope |
| --- | --- |
| `npm run test:features` | Application entry points and features outside `app/shared` |
| `npm run test:ui` | Shared components, stores and converters |
| `npm run test:core` | Shared core services, contracts and HTTP, excluding local data |
| `npm run test:local` | Local data sources and demo fixtures |

Use multiple includes to run related areas in one Angular build. Append
`--list-tests` to preview the files without compiling or executing them.

```sh
npm run test:group -- --include=app/asset --include=app/shared/ui/context/stores/app
npm run test:core -- --list-tests
```

Use `npm run test:coverage` for the complete Sonar execution and coverage reports.
This runs Angular and the service worker tests in sequence. Use `npm run test:worker:coverage`
to check the worker separately and produce `coverage/worker.lcov`.

## Independent frontend build

Run `make web` in this directory to build the selected web application.
`FRONTEND_FRAMEWORK` defaults to `angular` when unset or empty. The same
selection applies to Compose, GitHub Actions and GitLab CI. This checkout
ships Angular only. Selecting a missing implementation fails before npm runs.

Use `make android` or `make huawei` to build and verify a local debug APK.
Use `make ios` to prepare an Xcode project with the same web assets and
the app's 1024 px `mobile/ios/AppIcon.png` when the web build has no icon
of that size. The default release still targets web and Android.

Run these commands from the frontend root with registry access, Node from
`angular/.nvmrc` and an Android SDK. The first two commands build web alone.
The APK embeds the same `angular/prod` output. No server checkout is needed.

```sh
npm --prefix angular ci
npm --prefix angular run build:prod
npm --prefix mobile ci
npm --prefix mobile run android -- testProdDebugUnitTest assembleProdDebug
npm --prefix mobile run verify:apk -- android/app/build/outputs/apk/prod/debug/app-prod-debug.apk
```

Set `MYSCOUTEE_VERSION` once for both builds. Keep platform settings and
native extensions in `mobile/<platform>/`. Set the application's own origins
in `mobile/android/.env.*`. Never distribute a debug build.

The web and Android release share a version. The GitHub Actions repository
variable and GitLab CI/CD variable `ANDROID_SIGN` default to `false`.
The release includes an unsigned APK for direct installation and an unsigned
Android App Bundle (AAB) for Google Play. Download both files and
`frontend-packages.json` from the same GitHub release. From this checkout at
the matching tag, with the ignored Android signing files configured, run

```sh
python3 ../../myscoutee-ci/scripts/sign_android.py 1.6.1 /path/to/downloads
```

The verified signed files are written to the `signed/` subdirectory of the
download directory. Keep these files and signing credentials private.

GitHub uses the variable on version tag pushes. Branch checks stay unsigned.
For a trusted signing runner, set `ANDROID_SIGN=true` and supply
`ANDROID_KEYSTORE_BASE64` and `ANDROID_PROPERTIES_BASE64` as secrets.
The properties must point to `app/release.keystore`. Missing required
inputs fail a signed build.

The optional CI secret `ANDROID_GOOGLE_SERVICES_BASE64` supplies the Firebase
client configuration independently of signing. GitHub only passes it on a
version tag push. Use the Android app's own `google-services.json`. Its client
identifiers are visible in the APK. Keep server credentials off the device.

For a local signed build, place the application's own ignored files in
`mobile/android/` and run the following after building web.

```sh
ANDROID_SIGN=true npm --prefix mobile run android -- assembleProdRelease bundleProdRelease
npm --prefix mobile run verify:apk -- android/app/build/outputs/apk/prod/release/app-prod-release.apk
```

Native Firebase needs `mobile/android/app/google-services.json` at build
time. If CI omits it, use a local build with that file.
Signing the generic CI APK afterwards cannot add native Firebase support.

## 📥 Downloads

### Production image

[Web image 1.5.1 on GHCR](https://github.com/users/fssrepository/packages/container/myscoutee-nginx)
runs as `ghcr.io/fssrepository/myscoutee-nginx:1.5.1-prod`. This version updates
Android sign-in, Explore badges and touch controls on rating cards. The mobile bridge
registers push notifications for Google Play, Huawei AppGallery and iOS. Browser
notifications continue to use Firebase Web Push.

### Official manuals

| Manual | Document version | Applies to | Download |
|---|---:|---:|---|
| Operations Manual | 1.4.1 | MyScoutee 1.4.1 | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/manuals/MyScoutee_Operations_Manual_EN.pdf) |
| Administrator Manual | 1.4.1 | MyScoutee 1.4.1 | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/manuals/MyScoutee_Administrator_Manual_EN.pdf) |
| User Manual | 1.4.1 | MyScoutee 1.4.1 | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/manuals/MyScoutee_User_Manual_EN.pdf) |
| Integration API Guide | 1.4.1 | MyScoutee 1.4.1 / client 1.6.0 | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/manuals/MyScoutee_Integration_API_Guide_EN.pdf) |
| MCP User Guide | 1.4.1 | MyScoutee 1.4.1 / client 1.6.0 | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/manuals/MyScoutee_MCP_User_Guide_EN.pdf) |
| Microservices Guide | 1.4.1 | KVM laboratory / eight-service assemblies | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/manuals/MyScoutee_Microservices_Guide_EN.pdf) |

These manuals cover MyScoutee 1.4.1. The API and MCP guides distinguish verified
development behavior from external-host qualification.

### Presentations

| Presentation | Version | PDF | PowerPoint |
|---|---:|---|---|
| MyScoutee Network | 1.0.0 | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/pitches/MyScoutee_Network_Pitch_v1.0.0_EN.pdf) | [PPTX](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/pitches/MyScoutee_Network_Pitch_v1.0.0_EN.pptx) |
| MyScoutee Product | 1.0.0 | [PDF](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/pitches/MyScoutee_Product_Pitch_v1.0.0_EN.pdf) | [PPTX](https://raw.githubusercontent.com/fssrepository/myscoutee-frontend/master/guides/pitches/MyScoutee_Product_Pitch_v1.0.0_EN.pptx) |

---

## 🛠 Contributing

- Check the **Issues**  
- Submit a PR  
