import 'package:flutter_test/flutter_test.dart';
import 'package:sarvix_core/api/health.dart';
import 'package:sarvix_core/api/models.dart';

void main() {
  test('HealthResponse parses the contract shape', () {
    final health = HealthResponse.fromJson({
      'status': 'ok',
      'version': '0.1.0',
      'time': '2026-12-09T10:00:00.000Z',
      'database': 'ok',
    });
    expect(health.status, 'ok');
    expect(health.time.toUtc().hour, 10);
  });

  test('Settings round-trips to the update body without nulls', () {
    final settings = Settings.fromJson({
      'country': null,
      'currency': null,
      'locale': 'en-IN',
      'timeZone': 'UTC',
      'dateFormat': 'DD/MM/YYYY',
      'timeFormat': '24h',
      'weekStart': 1,
      'theme': 'system',
      'onboardingCompleted': false,
    });
    final body = settings.toUpdateJson();
    expect(body.containsKey('country'), isFalse);
    expect(body['locale'], 'en-IN');
    expect(settings.copyWith(country: 'IN').toUpdateJson()['country'], 'IN');
  });
}
