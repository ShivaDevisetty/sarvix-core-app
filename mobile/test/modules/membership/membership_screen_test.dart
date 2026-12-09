import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/api/api_client.dart';
import 'package:sarvix_core/api/token_store.dart';
import 'package:sarvix_core/modules/membership/membership_screen.dart';

import '../auth/fake_server.dart';

void main() {
  Future<void> pump(WidgetTester tester, FakeServer server) async {
    final tokens = MemoryTokenStore(server.issueToken());
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          sarvixApiProvider.overrideWithValue(
            SarvixApi(
              baseUrl: 'http://sarvix.test',
              tokens: tokens,
              client: server.client,
            ),
          ),
        ],
        child: const MaterialApp(home: MembershipScreen()),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets(
    'shows Free with its features, usage and an empty billing history',
    (tester) async {
      await pump(tester, FakeServer(onboarded: true));
      expect(find.text('Your plan: Free'), findsOneWidget);
      expect(find.text('Notes'), findsOneWidget);
      expect(find.text('2 (no limit)'), findsOneWidget);
      expect(
        find.text('Paid plans are coming soon. Nothing is charged.'),
        findsOneWidget,
      );
      expect(find.byKey(const Key('billing-empty')), findsOneWidget);
      expect(find.byKey(const Key('membership-ends')), findsNothing);
    },
  );

  testWidgets('a trial shows when it ends', (tester) async {
    final server = FakeServer(onboarded: true)
      ..membershipPlan = 'premium'
      ..membershipSource = 'trial'
      ..membershipEndsAt = '2027-01-31T12:00:00.000Z';
    await pump(tester, server);
    expect(find.text('Your plan: Premium'), findsOneWidget);
    expect(find.text('Trial'), findsOneWidget);
    expect(find.byKey(const Key('membership-ends')), findsOneWidget);
  });
}
