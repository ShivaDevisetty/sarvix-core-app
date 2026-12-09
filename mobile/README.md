# Sarvix Core mobile

Flutter app for Android and iOS. Requires Flutter 3.47 or later (CI uses
3.50.2). Material widgets come from `package:material_ui/material_ui.dart`.

## First-time setup

The repository holds the Dart sources only. Generate the native platform
folders once with Flutter installed (this keeps existing files):

```sh
flutter create --org <your.reverse.domain> --project-name sarvix_core --platforms=android,ios .
flutter pub get
```

Commit the generated `android/`, `ios/` and `pubspec.lock`.

## Common commands

```sh
flutter analyze
flutter test
flutter run --dart-define=SARVIX_API_URL=http://10.0.2.2:3000   # Android emulator
```

`lib/theme/tokens.g.dart` is generated from `design/tokens.json` by
`pnpm tokens` at the repository root. Do not edit it by hand.
