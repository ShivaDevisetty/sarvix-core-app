/// Mirrors the account schemas in contract/openapi.json (MeResponse,
/// Settings, Region). Hand-written until the generated client lands
/// (docs/adr/0005).
library;

class AccountUser {
  const AccountUser({
    required this.id,
    required this.name,
    required this.email,
    required this.emailVerified,
    required this.twoFactorEnabled,
  });

  final String id;
  final String name;
  final String email;
  final bool emailVerified;
  final bool twoFactorEnabled;

  factory AccountUser.fromJson(Map<String, Object?> json) => AccountUser(
    id: json['id']! as String,
    name: json['name']! as String,
    email: json['email']! as String,
    emailVerified: json['emailVerified']! as bool,
    twoFactorEnabled: json['twoFactorEnabled']! as bool,
  );
}

class Settings {
  const Settings({
    required this.country,
    required this.currency,
    required this.locale,
    required this.timeZone,
    required this.dateFormat,
    required this.timeFormat,
    required this.weekStart,
    required this.theme,
    required this.onboardingCompleted,
  });

  final String? country;
  final String? currency;
  final String locale;
  final String timeZone;
  final String dateFormat;
  final String timeFormat;
  final int weekStart;

  /// `system`, `light` or `dark`.
  final String theme;
  final bool onboardingCompleted;

  factory Settings.fromJson(Map<String, Object?> json) => Settings(
    country: json['country'] as String?,
    currency: json['currency'] as String?,
    locale: json['locale']! as String,
    timeZone: json['timeZone']! as String,
    dateFormat: json['dateFormat']! as String,
    timeFormat: json['timeFormat']! as String,
    weekStart: (json['weekStart']! as num).toInt(),
    theme: json['theme']! as String,
    onboardingCompleted: json['onboardingCompleted']! as bool,
  );

  Settings copyWith({
    String? country,
    String? currency,
    String? locale,
    String? timeZone,
    String? dateFormat,
    String? timeFormat,
    int? weekStart,
    String? theme,
  }) => Settings(
    country: country ?? this.country,
    currency: currency ?? this.currency,
    locale: locale ?? this.locale,
    timeZone: timeZone ?? this.timeZone,
    dateFormat: dateFormat ?? this.dateFormat,
    timeFormat: timeFormat ?? this.timeFormat,
    weekStart: weekStart ?? this.weekStart,
    theme: theme ?? this.theme,
    onboardingCompleted: onboardingCompleted,
  );

  /// Body for PATCH /api/v1/me/settings.
  Map<String, Object?> toUpdateJson() => {
    'country': ?country,
    'currency': ?currency,
    'locale': locale,
    'timeZone': timeZone,
    'dateFormat': dateFormat,
    'timeFormat': timeFormat,
    'weekStart': weekStart,
    'theme': theme,
  };
}

class Me {
  const Me({required this.user, required this.settings});

  final AccountUser user;
  final Settings settings;

  factory Me.fromJson(Map<String, Object?> json) => Me(
    user: AccountUser.fromJson(json['user']! as Map<String, Object?>),
    settings: Settings.fromJson(json['settings']! as Map<String, Object?>),
  );
}

class Region {
  const Region({
    required this.country,
    required this.name,
    required this.currency,
    required this.locale,
    required this.timeZone,
    required this.dateFormat,
    required this.timeFormat,
    required this.weekStart,
  });

  final String country;
  final String name;
  final String currency;
  final String locale;
  final String timeZone;
  final String dateFormat;
  final String timeFormat;
  final int weekStart;

  factory Region.fromJson(Map<String, Object?> json) => Region(
    country: json['country']! as String,
    name: json['name']! as String,
    currency: json['currency']! as String,
    locale: json['locale']! as String,
    timeZone: json['timeZone']! as String,
    dateFormat: json['dateFormat']! as String,
    timeFormat: json['timeFormat']! as String,
    weekStart: (json['weekStart']! as num).toInt(),
  );
}
