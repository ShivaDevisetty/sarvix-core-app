import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/modules/ids/mrz.dart';
import 'package:sarvix_core/modules/ids/scanner.dart';
import 'package:sarvix_core/modules/ids/templates.dart';
import 'package:sarvix_core/modules/vault/crypto.dart';
import 'package:sarvix_core/modules/vault/generator.dart';
import 'package:sarvix_core/modules/vault/items.dart';
import 'package:sarvix_core/modules/vault/session.dart';
import 'package:sarvix_core/modules/vault/strength.dart';

import '../auth/auth_flow_test.dart' show pumpApp;
import '../auth/fake_server.dart';
import '../productivity_test.dart' show openFromMenu;

// Test-only passwords for the fake server; not real secrets.
const master = 'Harbour-Lantern-Quiet-81';
const view = 'Copper-Meadow-Violin-27';
const secret = 'Zx8!correct-Pony-Staple';

class MemoryDeviceKeys extends DeviceKeyStore {
  ({String id, String kind, Uint8List key})? saved;
  @override
  Future<({String id, String kind, Uint8List key})?> read() async => saved;
  @override
  Future<void> write(String id, String kind, List<int> key) async =>
      saved = (id: id, kind: kind, key: Uint8List.fromList(key));
  @override
  Future<void> clear() async => saved = null;
}

class FakeBiometrics extends BiometricGate {
  @override
  Future<bool> available() async => false;
}

class FakeScanner extends IdScanner {
  String? text;
  @override
  Future<String?> scan({required bool camera}) async => text;
}

Future<(FakeServer, MemoryDeviceKeys, FakeScanner)> start(
  WidgetTester tester,
) async {
  final server = FakeServer(onboarded: true);
  final keys = MemoryDeviceKeys();
  final scanner = FakeScanner();
  await pumpApp(
    tester,
    server,
    storedToken: server.issueToken(),
    overrides: [
      // Cheap key derivation keeps widget tests fast; the real cost is
      // covered by the crypto vectors.
      vaultKdfProvider.overrideWithValue(
        const KdfParams(memoryKiB: 64, iterations: 1, parallelism: 1),
      ),
      deviceKeyStoreProvider.overrideWithValue(keys),
      biometricGateProvider.overrideWithValue(FakeBiometrics()),
      idScannerProvider.overrideWithValue(scanner),
    ],
  );
  return (server, keys, scanner);
}

/// Scrolls to the widget with [key], taps it and settles.
Future<void> tapKey(WidgetTester tester, String key) async {
  final finder = find.byKey(Key(key));
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> setUpVault(WidgetTester tester) async {
  await tester.tap(find.text('Vault'));
  await tester.pumpAndSettle();
  await tester.enterText(find.byKey(const Key('vault-master')), master);
  await tester.enterText(find.byKey(const Key('vault-master-2')), master);
  await tester.enterText(find.byKey(const Key('vault-view')), view);
  await tester.enterText(find.byKey(const Key('vault-view-2')), view);
  await tapKey(tester, 'vault-create');
  expect(find.byKey(const Key('recovery-key')), findsOneWidget);
  await tapKey(tester, 'recovery-saved');
  await tapKey(tester, 'recovery-done');
}

Future<void> enterView(WidgetTester tester, String password) async {
  await tester.enterText(find.byKey(const Key('view-password')), password);
  await tapKey(tester, 'view-confirm');
}

/// Unmounts the app so timers (auto-lock, auto-hide) are cancelled.
Future<void> finish(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pumpAndSettle();
}

String _mrzLine2(String number, String birth, String expiry) {
  final doc = number.padRight(9, '<');
  final opt = '<' * 14;
  final optCheck = checkDigit(opt);
  final head =
      '$doc${checkDigit(doc)}UTO$birth${checkDigit(birth)}F'
      '$expiry${checkDigit(expiry)}$opt$optCheck';
  final composite =
      head.substring(0, 10) + head.substring(13, 20) + head.substring(21, 43);
  return '$head${checkDigit(composite)}';
}

void main() {
  final vectors = jsonDecode(
    File('../contract/test-vectors/vault.json').readAsStringSync(),
  ) as Map<String, dynamic>;

  group('shared vectors', () {
    test('strength matches the web', () {
      for (final v
          in (vectors['strength'] as List).cast<Map<String, dynamic>>()) {
        final s = estimateStrength(v['password'] as String);
        expect(s.score, v['score'], reason: v['password'] as String);
        expect(s.bits, closeTo((v['bits'] as num).toDouble(), 0.05));
        expect(s.warnings, v['warnings']);
      }
    });

    test('MRZ parsing matches the web', () {
      for (final v in (vectors['mrz'] as List).cast<Map<String, dynamic>>()) {
        final r = parseMrz(
          v['text'] as String,
          today: DateTime.parse(v['today'] as String),
        );
        final want = v['result'] as Map?;
        if (want == null) {
          expect(r, isNull, reason: v['name'] as String);
          continue;
        }
        expect(r, isNotNull, reason: v['name'] as String);
        final checks = want['checks'] as Map;
        expect(
          {
            'format': r!.format,
            'documentCode': r.documentCode,
            'issuingState': r.issuingState,
            'surname': r.surname,
            'givenNames': r.givenNames,
            'documentNumber': r.documentNumber,
            'nationality': r.nationality,
            'birthDate': r.birthDate,
            'sex': r.sex,
            'expiryDate': r.expiryDate,
            'optional': r.optional,
            'checks': {
              'documentNumber': r.checks.documentNumber,
              'birthDate': r.checks.birthDate,
              'expiryDate': r.checks.expiryDate,
              'composite': r.checks.composite,
            },
            'valid': r.valid,
          },
          {...want, 'checks': checks},
          reason: v['name'] as String,
        );
      }
    });
  });

  group('helpers', () {
    test('generator honours its options', () {
      final p = generatePassword(
        const PasswordOptions(length: 30, symbols: false),
      );
      expect(p.length, 30);
      expect(RegExp(r'^[a-zA-Z0-9]+$').hasMatch(p), isTrue);
      expect(RegExp('[Il1O0o]').hasMatch(p), isFalse);
      final phrase = generatePassphrase(words: 5);
      expect(phrase.split('-').length, 5);
    });

    test('password history keeps old passwords', () {
      final s = ItemSecret(password: 'one').withPassword('two', 5);
      expect(s.password, 'two');
      expect(s.history.single.password, 'one');
      expect(maskedHint('4242 4242 4242 1234'), '•••• 1234');
      expect(hostOf('www.example.com/login'), 'example.com');
    });

    test('ID templates and dates', () {
      expect(templateFor('tax_id', 'IN').label, 'PAN card');
      expect(
        numberLooksValid(templateFor('tax_id', 'IN'), 'ABCDE1234F'),
        isTrue,
      );
      expect(numberLooksValid(templateFor('tax_id', 'IN'), '12'), isFalse);
      expect(countryFromMrz('GBR'), 'GB');
      expect(findDates('Issued 01/02/2020 Expires 31 Jan 2030'), [
        '2020-02-01',
        '2030-01-31',
      ]);
      expect(
        expiryState(
          lifetime: false,
          expiryDate: '2027-01-01',
          warningDays: 90,
          today: '2026-12-09',
        ),
        'expiring',
      );
    });
  });

  testWidgets('set up, add an item, reveal it with the view password', (
    tester,
  ) async {
    final (server, _, _) = await start(tester);
    await setUpVault(tester);
    expect(server.vault.vault!['recoveryConfirmed'], isTrue);
    expect(find.textContaining('Your Vault is empty'), findsOneWidget);

    await tapKey(tester, 'vault-add');
    await tester.enterText(find.byKey(const Key('item-title')), 'Bank login');
    await tester.enterText(
      find.byKey(const Key('item-username')),
      'asha@example.test',
    );
    await tester.enterText(find.byKey(const Key('item-password')), secret);
    await tapKey(tester, 'item-save');
    await enterView(tester, 'not the view password');
    expect(find.text('That is not your view password.'), findsOneWidget);
    await enterView(tester, view);
    expect(find.text('Bank login'), findsOneWidget);

    // The server holds only envelopes.
    final stored = jsonEncode(server.vault.items);
    expect(stored.contains(secret), isFalse);
    expect(stored.contains('Bank login'), isFalse);

    await tester.tap(find.text('Bank login'));
    await tester.pumpAndSettle();
    expect(find.text(secret), findsNothing);
    await tapKey(tester, 'item-reveal');
    await enterView(tester, view);
    expect(find.text(secret), findsOneWidget);
    expect(server.vault.reveals, 1);

    // Secrets hide again after 20 seconds.
    await tester.pump(const Duration(seconds: 21));
    expect(find.text(secret), findsNothing);
    await finish(tester);
  });

  testWidgets('locks and unlocks with the master password or a PIN', (
    tester,
  ) async {
    final (server, keys, _) = await start(tester);
    await setUpVault(tester);

    await tester.tap(find.byIcon(Icons.settings_outlined).last);
    await tester.pumpAndSettle();
    await tapKey(tester, 'quick-pin');
    await tester.enterText(find.byKey(const Key('quick-master')), master);
    await tester.enterText(find.byKey(const Key('quick-pin-value')), '482913');
    await tapKey(tester, 'quick-confirm');
    expect(keys.saved?.kind, 'pin');
    expect(server.vault.devices, hasLength(1));
    await tester.pageBack();
    await tester.pumpAndSettle();

    await tapKey(tester, 'vault-lock');
    await tester.enterText(find.byKey(const Key('vault-pin')), '111111');
    await tapKey(tester, 'vault-pin-unlock');
    expect(find.text('That PIN is not right.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('vault-pin')), '482913');
    await tapKey(tester, 'vault-pin-unlock');
    expect(find.byKey(const Key('vault-add')), findsOneWidget);

    await tapKey(tester, 'vault-lock');
    await tester.enterText(
      find.byKey(const Key('vault-unlock-master')),
      'wrong master password',
    );
    await tapKey(tester, 'vault-unlock');
    expect(find.text('That is not your master password.'), findsOneWidget);
    await tester.enterText(
      find.byKey(const Key('vault-unlock-master')),
      master,
    );
    await tapKey(tester, 'vault-unlock');
    expect(find.byKey(const Key('vault-add')), findsOneWidget);
    await finish(tester);
  });

  testWidgets('My IDs: scan a passport, save it masked, reveal the number', (
    tester,
  ) async {
    final (server, _, scanner) = await start(tester);
    await setUpVault(tester);
    await openFromMenu(tester, 'menu-ids');
    expect(find.textContaining('No documents yet'), findsOneWidget);

    scanner.text =
        'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\n'
        '${_mrzLine2('X1234567', '740812', '270201')}';
    await tapKey(tester, 'ids-add');
    await tapKey(tester, 'doc-scan');
    expect(find.textContaining('machine-readable zone'), findsOneWidget);
    expect(find.text('ANNA MARIA ERIKSSON'), findsOneWidget);

    await tapKey(tester, 'doc-save');
    await enterView(tester, view);

    final doc = server.vault.docs.single;
    expect(doc['expiryDate'], '2027-02-01');
    expect(jsonEncode(doc).contains('X1234567'), isFalse);
    expect(find.textContaining('•••• 4567'), findsOneWidget);

    await tester.tap(find.byKey(Key('doc-${doc['id']}')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'doc-reveal');
    await enterView(tester, view);
    expect(find.text('X1234567'), findsOneWidget);
    await finish(tester);
  });
}
