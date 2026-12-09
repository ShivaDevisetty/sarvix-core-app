import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sarvix_core/api/api_client.dart';
import 'package:sarvix_core/api/health.dart';
import 'package:sarvix_core/app/app.dart';

void main() {
  testWidgets('shows API health from the provider', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          healthProvider.overrideWith(
            (ref) async => HealthResponse(
              status: 'ok',
              version: '0.1.0',
              time: DateTime.utc(2026, 12, 9),
              database: 'ok',
            ),
          ),
        ],
        child: const SarvixApp(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Sarvix Core'), findsOneWidget);
    expect(find.text('API ok, database ok'), findsOneWidget);
  });

  test('HealthResponse parses the contract shape', () {
    final health = HealthResponse.fromJson({
      'status': 'degraded',
      'version': '0.1.0',
      'time': '2026-12-09T10:00:00.000Z',
      'database': 'unavailable',
    });
    expect(health.status, 'degraded');
    expect(health.time.isUtc, isTrue);
  });
}
