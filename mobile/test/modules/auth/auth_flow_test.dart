import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/api/api_client.dart';
import 'package:sarvix_core/api/token_store.dart';
import 'package:sarvix_core/app/app.dart';

import 'fake_server.dart';

Future<MemoryTokenStore> pumpApp(
  WidgetTester tester,
  FakeServer server, {
  String? storedToken,
  List<Override> overrides = const [],
}) async {
  final tokens = MemoryTokenStore(storedToken);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        tokenStoreProvider.overrideWithValue(tokens),
        sarvixApiProvider.overrideWithValue(
          SarvixApi(
            baseUrl: 'http://sarvix.test',
            tokens: tokens,
            client: server.client,
          ),
        ),
        ...overrides,
      ],
      child: const SarvixApp(),
    ),
  );
  await tester.pumpAndSettle();
  return tokens;
}

Future<void> signIn(WidgetTester tester, {String? password}) async {
  await tester.tap(find.text('Sign in'));
  await tester.pumpAndSettle();
  await tester.enterText(find.byKey(const Key('email')), FakeServer.email);
  await tester.enterText(
    find.byKey(const Key('password')),
    password ?? FakeServer.password,
  );
  await tester.tap(find.byKey(const Key('sign-in')));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('starts on the welcome screen when signed out', (tester) async {
    await pumpApp(tester, FakeServer());
    expect(find.text('Your life admin, in one private place.'), findsOneWidget);
  });

  testWidgets('shows a plain error for a wrong password', (tester) async {
    final tokens = await pumpApp(tester, FakeServer());
    await signIn(tester, password: 'not the password');
    expect(
      find.text("That email and password don't match an account."),
      findsOneWidget,
    );
    expect(await tokens.read(), isNull);
  });

  testWidgets('new account: sign in, onboarding, then the shell', (
    tester,
  ) async {
    final server = FakeServer();
    final tokens = await pumpApp(tester, server);
    await signIn(tester);

    expect(find.text("Let's set things up"), findsOneWidget);
    expect(await tokens.read(), isNotNull);

    // Finish is disabled until a country and currency are chosen.
    final finish = find.byKey(const Key('save-preferences'));
    expect(tester.widget<FilledButton>(finish).onPressed, isNull);

    await tester.tap(find.byKey(const Key('country')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('India').last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(finish);
    await tester.tap(finish);
    await tester.pumpAndSettle();

    expect(server.onboarded, isTrue);
    expect(server.settings['currency'], 'INR');
    expect(server.settings['timeZone'], 'Asia/Kolkata');
    expect(find.byKey(const Key('greeting')), findsOneWidget);
    expect(find.textContaining('Asha'), findsWidgets);
    expect(find.byType(NavigationBar), findsOneWidget);
  });

  testWidgets('two-step sign-in relays the challenge cookie', (tester) async {
    final server = FakeServer(twoFactor: true, onboarded: true);
    final tokens = await pumpApp(tester, server);
    await signIn(tester);

    expect(find.text('Two-step verification'), findsOneWidget);
    expect(await tokens.read(), isNull);

    await tester.enterText(find.byKey(const Key('code')), '000000');
    await tester.tap(find.byKey(const Key('verify')));
    await tester.pumpAndSettle();
    expect(find.text('That code is not correct.'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('code')), FakeServer.totp);
    await tester.tap(find.byKey(const Key('verify')));
    await tester.pumpAndSettle();

    final verify = server.requests.lastWhere(
      (r) => r.url.path.endsWith('/verify-totp'),
    );
    // Only name=value pairs are sent back, never cookie attributes.
    expect(
      verify.headers['cookie'],
      '${FakeServer.challengeCookie}; better-auth.session_data=',
    );
    expect(await tokens.read(), isNotNull);
    expect(find.byKey(const Key('greeting')), findsOneWidget);
  });

  testWidgets('a stored token that was revoked returns to welcome', (
    tester,
  ) async {
    final tokens = await pumpApp(
      tester,
      FakeServer(onboarded: true),
      storedToken: 'revoked-token',
    );
    expect(find.text('Your life admin, in one private place.'), findsOneWidget);
    expect(await tokens.read(), isNull);
  });

  testWidgets('a valid stored token opens the shell directly', (tester) async {
    final server = FakeServer(onboarded: true);
    await pumpApp(tester, server, storedToken: server.issueToken());
    expect(find.byKey(const Key('greeting')), findsOneWidget);
  });

  testWidgets('sign out ends the session and forgets the token', (
    tester,
  ) async {
    final server = FakeServer(onboarded: true);
    final token = server.issueToken();
    final tokens = await pumpApp(tester, server, storedToken: token);

    await tester.tap(find.text('Menu'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.byKey(const Key('sign-out')), 200);
    await tester.ensureVisible(find.byKey(const Key('sign-out')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('sign-out')));
    await tester.pumpAndSettle();

    expect(server.validTokens, isNot(contains(token)));
    expect(await tokens.read(), isNull);
    expect(find.text('Your life admin, in one private place.'), findsOneWidget);
  });

  testWidgets('forgot password confirms without revealing accounts', (
    tester,
  ) async {
    await pumpApp(tester, FakeServer());
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Forgot password?'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('email')), 'who@example.test');
    await tester.tap(find.text('Send reset link'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('reset-sent')), findsOneWidget);
  });
}
