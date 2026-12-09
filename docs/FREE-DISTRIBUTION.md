# Distributing without paying Apple $99/year

Apple charges $99/year for the Developer Program. That fee buys exactly one thing:
a **distribution certificate** that lets an IPA install on devices you don't own and
reach TestFlight / the App Store. Everything else is free.

## The free options, ranked

### 1. PWA on GitHub Pages — free, no Apple account, works today

`.github/workflows/pages.yml` publishes `adopt-mega-app/` to
`https://scorpionlegend.github.io/adopt-mega-servers/`.

On iPhone: open that URL in **Safari** → Share → **Add to Home Screen**.

What you get:
- Own icon on the home screen, launches full-screen with no browser chrome
- Works offline after first load (service worker)
- Notifications while the app is open or refreshing
- Updates the moment you push to `main` — no review, no waiting

What you don't get:
- No App Store listing, no TestFlight
- Notifications while the app is fully closed need a push server (FCM/APNs)
- Apple can't reject it, but it also won't appear in any store

This is the only option that is genuinely free, permanent, and requires no Apple ID.

### 2. Android APK from GitHub Releases — free

`.github/workflows/android-apk.yml` builds the APK on GitHub's runners and attaches
it to a release when you push a tag:

```bash
git tag v1.0.0 && git push origin v1.0.0
```

Users download the APK and install it (they must allow "install unknown apps" once).
No Play Store, no $25 registration, no review.

### 3. Free Apple ID + Sideloadly / AltStore — free, but 7-day expiry

Sign in to Xcode with a free Apple ID, or let Sideloadly re-sign the IPA with it.
The app installs on **your own** device and expires after **7 days**, then needs
re-signing. No TestFlight, no App Store, no distribution to other people.

This is signing, just free signing. It is not a way around signing.

### 4. Apple Developer Program — $99/year

The only path to a distributable IPA, TestFlight, or the App Store.

## Why an unsigned IPA can't be installed

iOS verifies the code signature at launch. An unsigned `Payload/App.app` has no
`_CodeSignature/` and no `embedded.mobileprovision`, so the kernel refuses to execute
it. The Simulator skips this check, which is why an unsigned build runs there and
still fails on a real iPhone.

`ios/DerivedData/AdoptMega-unsigned.ipa` is therefore an artifact, not a product.
Its only real use is as input to a re-signing tool (option 3).

## Recommendation

Ship the **PWA on GitHub Pages** as the free iOS experience and the **APK on GitHub
Releases** for Android. Both cost nothing and neither needs an Apple account. Keep the
native iOS project in the repo so that if you ever do pay the $99, the archive and
export are one command each.
