/// Build-time configuration, set with
/// `flutter run --dart-define=SARVIX_API_URL=https://...`.
class AppConfig {
  const AppConfig._();

  /// Base URL of the Sarvix API. Android emulators reach the host at 10.0.2.2.
  static const apiBaseUrl = String.fromEnvironment(
    'SARVIX_API_URL',
    defaultValue: 'http://localhost:3000',
  );
}
