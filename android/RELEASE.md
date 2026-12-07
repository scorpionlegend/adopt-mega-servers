# Building and signing the Android release

## 1. Create your upload keystore (once, keep it forever)

Run this yourself — the password must never be written into a file or a command
line that gets logged. Replace the placeholders:

```bash
keytool -genkeypair -v \
  -keystore android/release.keystore \
  -alias adoptmega \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storepass <YOUR_STORE_PASSWORD> \
  -keypass <YOUR_KEY_PASSWORD> \
  -dname "CN=Scorpionlegend LLC, O=Scorpionlegend LLC, L=Redmond, ST=Oregon, C=US"
```

`keytool` ships with the JDK at `.jdk/jdk21/bin/keytool.exe`.

Back this file up. If you lose it you cannot ship an update to the same listing —
Play requires every update to be signed with the same key (unless you enrol in Play
App Signing and upload a new key).

## 2. Point Gradle at it

Copy the template and fill in the real values:

```bash
cp android/keystore.properties.example android/keystore.properties
```

```properties
storeFile=../release.keystore
storePassword=<YOUR_STORE_PASSWORD>
keyAlias=adoptmega
keyPassword=<YOUR_KEY_PASSWORD>
```

`android/keystore.properties` and `android/*.keystore` are in `.gitignore`. Never
commit either one.

## 3. Build

```bash
export JAVA_HOME='C:\Users\1341Guest\Documents\Projects\Adoptmegaservers\.jdk\jdk21'
cd android
./gradlew.bat bundleRelease
```

Output: `android/app/build/outputs/bundle/release/app-release.aab` — this is the file
you upload to Play Console.

Without `android/keystore.properties` the release build still runs, but the AAB comes
out **unsigned** and Play will reject it. The signing config is only applied when that
file exists, so the pipeline is testable before you create a key.

Debug build for testing on a device or emulator:

```bash
./gradlew.bat assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## 4. Version bumps for later releases

In `android/app/build.gradle`, raise `versionCode` by 1 for every upload and set
`versionName` to the public version. Play rejects a repeated `versionCode`.

## 5. iOS

The `ios/` folder is generated but cannot be built on Windows. On a Mac:

```bash
npm install
npx cap sync ios
npx cap open ios
```

Then set the signing team in Xcode, bump the build number, and archive. Push
notifications on iOS additionally need an Apple Developer account and an APNs key.
