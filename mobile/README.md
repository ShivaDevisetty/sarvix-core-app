# Sarvix Core mobile

Flutter app for Android and iOS. Requires Flutter 3.47 or later (CI uses
3.50.2). Material widgets come from `package:material_ui/material_ui.dart`.

App ID: `com.sarvix.core` (Android `applicationId`, iOS bundle identifier).
It cannot change after the first store release. The Kotlin package
(`namespace`) is `com.sarvix.sarvix_core`; that is internal and may differ.

## Running

```sh
flutter pub get
flutter run --dart-define=SARVIX_API_URL=http://10.0.2.2:3000   # Android emulator
flutter run --dart-define=SARVIX_API_URL=http://localhost:3000  # iOS simulator
```

Start the web app first (`pnpm dev` at the repository root); the mobile app
uses its API.

## How sign-in works

- The app calls the same Better Auth endpoints as the web app and stores the
  session token from the `set-auth-token` response header in the device's
  secure storage (Keychain / Android Keystore). Requests send it as
  `Authorization: Bearer <token>`.
- On launch the stored token is checked with `GET /api/v1/me`; a token that
  was revoked elsewhere is discarded and the welcome screen is shown.
- Two-step sign-in: the server answers the password step with a short-lived
  challenge cookie; the app sends it back with the 6-digit or backup code.
- Email confirmation and password-reset links open the web app. After
  confirming, return to the app and sign in.

Not yet in the app (use the web app): changing the password, setting up
two-step verification, the signed-in device list, data export and account
deletion. App lock (PIN or biometrics) is also still to come.

## Commands

```sh
flutter analyze
flutter test
dart format lib test
```

`lib/theme/tokens.g.dart` is generated from `design/tokens.json` by
`pnpm tokens` at the repository root. Do not edit it by hand.

## Widgets, shortcuts and calendar sync

- `sarvix://` links, app shortcuts, the Android widget and Quick Settings tile
  work as built. On iOS, the widget extension and App Group need one-time Xcode
  setup: see [ios/SarvixWidget/README.md](ios/SarvixWidget/README.md).
- Phone calendar sync asks for calendar access the first time it is turned on
  (Calendar screen › sync button).
- Release signing reads `android/key.properties` when it exists (written by the
  Android workflow; never committed). See [ADR 0019](../docs/adr/0019-release-pipeline-and-backups.md).
