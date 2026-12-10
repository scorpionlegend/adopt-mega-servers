# Adopt Mega Servers

Mobile app for [adoptmegaservers.fans](https://adoptmegaservers.fans) — find open Adopt Me
grind servers, check host status, and get alerts when a server opens.

The app is a static web app wrapped with **Capacitor 9** so it ships to both the Play Store
and the App Store from one codebase.

## Layout

| Path | What it is |
|---|---|
| `src/` | The app itself — React 19 + TypeScript, built by Vite. **Single source of truth.** |
| `public/` | Static files copied verbatim into the build: icons, `manifest.webmanifest`, `sw.js` |
| `index.html` | Vite entry point and the SVG icon sprite |
| `vite.config.ts` | Build config; `outDir` is `adopt-mega-app/`, which is Capacitor's `webDir` |
| `adopt-mega-app/` | **Build output** (gitignored). Regenerate with `npm run build`. |
| `capacitor.config.json` | Capacitor config; `webDir` points at `adopt-mega-app/` |
| `android/` | Android Studio project (Capacitor 9, AGP 9.4.1, Gradle 9.8.2, compileSdk 37) |
| `ios/` | Xcode project (Swift Package Manager, iOS 16.0+) |
| `assets/` | Icon and splash sources for `@capacitor/assets` |
| `store/` | Play Store listing copy, data-safety answers, feature graphic, screenshots |

App ID `fans.adoptmegaservers.app` · version 1.0.0 (versionCode 1 / build 1).

## Setup

Requires **Node 24+** (Capacitor 9 requires `node >= 24`).

```bash
npm install
npm run build     # typecheck + bundle into adopt-mega-app/
npx cap sync
```

`npx cap sync` copies the built `adopt-mega-app/` into both native projects. The generated
copies are gitignored on purpose — editing them directly causes drift, and a stale copy inside
the APK already caused one hard-to-find bug.

`npm run dev` serves the app at `http://localhost:5173` with hot reload.

## Android

Needs a JDK 21 and the Android SDK. On Windows, Gradle requires `JAVA_HOME` in Windows form:

```bash
export JAVA_HOME='C:\path\to\jdk21'
cd android
./gradlew.bat assembleDebug     # app/build/outputs/apk/debug/app-debug.apk
./gradlew.bat bundleRelease     # app/build/outputs/bundle/release/app-release.aab
```

On macOS/Linux use `./gradlew` and a POSIX `JAVA_HOME`.

`bundleRelease` produces an **unsigned** AAB unless `android/keystore.properties` exists.
See [`android/RELEASE.md`](android/RELEASE.md) for the keystore command and signing steps.
Never commit `keystore.properties` or `*.keystore`.

## iOS

**Requires macOS with Xcode.** The iOS SDK and `codesign` exist only on macOS, so an IPA
cannot be produced on Windows or Linux.

```bash
npm install
npx cap sync ios
npx cap open ios
```

Then set the signing team in Xcode, bump the build number, and Archive → Distribute.
An IPA that installs on devices or reaches TestFlight also needs the Apple Developer
Program ($99/year).

## Notifications

Alerts use `@capacitor/local-notifications` on device and the service worker on the web.
Both paths live in `src/lib/notifications.ts`; the native branch is selected by
`Capacitor.isNativePlatform()`.

Two things to know if you touch this code:

- `isExactNotification` must stay `false`. The plugin defaults it to `true`, which diverts an
  immediate alert to the "Alarms & reminders" settings screen instead of posting it.
- The service worker is deliberately **not** registered on native. Assets ship inside the
  app, so caching only serves stale files.

Notifications that arrive while the app is fully closed need a push server (FCM/APNs) plus
credentials; that is not built.

## Known limits

- **Messages** is local-only: threads and drafts live on the device and are not sent to the
  site or to other users.
- **Account** shows a Guest profile with a link to sign in on the website. There are no
  in-app accounts yet.
- **Server data** is fetched live from `adoptmegaservers.fans` through the push Worker's
  `/servers` route. There is no bundled snapshot; if the Worker is unreachable the Servers
  tab shows `Offline` rather than stale data.

## Before submitting to the stores

1. **Apple guideline 4.2** rejects apps that are just a website in a shell. Real accounts and
   real messaging are what make this pass review.
2. **Trademark** — "Adopt Me" is a Roblox / Uplift Games property. Store IP and impersonation
   policies are enforced; the outcome is not predictable.
3. **Account deletion** — required in-app by Apple once the app has accounts.

This is an unofficial community server tracker. It is not affiliated with, endorsed by or
sponsored by Roblox Corporation or Uplift Games.
