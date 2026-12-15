import 'dart:async';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/modules/fitness/barcode.dart';
import 'package:sarvix_core/modules/fitness/health_sync.dart';
import 'package:sarvix_core/modules/journey/journey_screen.dart';
import 'package:sarvix_core/modules/travel/share_intake.dart';
import 'package:sarvix_core/theme/app_theme.dart';
import 'package:sarvix_core/theme/tokens.g.dart';

import '../auth/auth_flow_test.dart' show pumpApp;
import '../auth/fake_server.dart';

class FakeHealth implements HealthAdapter {
  final asked = <Set<String>>[];
  @override
  String? get platform => 'health_connect';
  @override
  Future<bool> authorize(Set<String> types) async {
    asked.add(types);
    return true;
  }

  @override
  Future<HealthBatch> read(
    Set<String> types,
    DateTime from,
    DateTime to,
  ) async => const HealthBatch(
    days: [
      {'date': '2026-12-09', 'steps': 9100, 'sleepMin': 430},
    ],
    body: [
      {'date': '2026-12-09', 'weightKg': 78.4},
    ],
  );
}

Future<FakeServer> lifeApp(
  WidgetTester tester, {
  void Function(FakeServer)? seed,
  List<Override> overrides = const [],
}) async {
  final server = FakeServer(onboarded: true);
  seed?.call(server);
  await pumpApp(
    tester,
    server,
    storedToken: server.issueToken(),
    overrides: [
      healthDeviceIdProvider.overrideWith((ref) async => 'device-1'),
      ...overrides,
    ],
  );
  return server;
}

Future<void> openMenuItem(WidgetTester tester, String key) async {
  await tester.tap(find.text('Menu'));
  await tester.pumpAndSettle();
  await tester.ensureVisible(find.byKey(Key(key)));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

Future<void> tapVisible(WidgetTester tester, Finder f) async {
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

void main() {
  // The placeholder test font is far wider than the real one.
  setUpAll(() async {
    final font = File('assets/fonts/Metropolis-500.otf').readAsBytesSync();
    final loader = FontLoader(SarvixFonts.family)
      ..addFont(Future.value(ByteData.sublistView(font)));
    await loader.load();
  });

  testWidgets('the Menu opens Fitness, Travel and My Journey', (tester) async {
    await lifeApp(tester);
    await openMenuItem(tester, 'menu-fitness');
    expect(find.text('Rest day'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await openMenuItem(tester, 'menu-travel');
    expect(find.text('Countries visited'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await openMenuItem(tester, 'menu-journey');
    expect(find.text('The Realm'), findsOneWidget);
  });

  for (final scale in [1.0, 1.3]) {
    testWidgets('Realm labels never cover each other at ${scale}x text', (
      tester,
    ) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(360, 800);
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: SarvixTheme.light(),
            home: Scaffold(
              body: Realm(counts: const {}, palette: 'day', onSelect: (_) {}),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final labels = [
        for (final id in [
          'academy',
          'guild',
          'observatory',
          'arena',
          'hearth',
          'treasury',
          'harbour',
        ])
          tester.getRect(find.byKey(Key('realm-$id'))),
      ];
      final map = tester.getRect(find.byType(Realm));
      for (final (i, a) in labels.indexed) {
        expect(map.contains(a.topLeft) && map.contains(a.bottomRight), isTrue);
        for (final b in labels.skip(i + 1)) {
          expect(a.overlaps(b), isFalse);
        }
      }
    });
  }

  testWidgets('logs a food by search and by barcode', (tester) async {
    final server = await lifeApp(
      tester,
      overrides: [
        barcodeScanProvider.overrideWithValue((_) async => '3017620422003'),
      ],
    );
    await openMenuItem(tester, 'menu-fitness');
    await tester.tap(find.text('Food'));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('food-add-breakfast')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('food-search')), 'oats');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    expect(find.textContaining('USDA FoodData Central'), findsOneWidget);
    await tester.tap(find.text('Rolled oats'));
    await tester.pumpAndSettle();
    // One cup is 80 g: 389 kcal per 100 g comes to 311 kcal.
    expect(find.textContaining('311 kcal'), findsOneWidget);
    await tester.tap(find.byKey(const Key('portion-log')));
    await tester.pumpAndSettle();
    expect(server.life.foodEntries.single['grams'], 80);
    expect(find.text('Rolled oats'), findsOneWidget);

    await tester.tap(find.byKey(const Key('food-add-snacks')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('food-scan')));
    await tester.pumpAndSettle();
    expect(find.text('Hazelnut spread'), findsOneWidget);
    await tester.tap(find.byKey(const Key('portion-log')));
    await tester.pumpAndSettle();
    expect(server.life.foodEntries.last['meal'], 'snacks');
    expect((server.life.foodEntries.last['nutrients']! as Map)['kcal'], 81);

    await tapVisible(tester, find.byKey(const Key('water-250')));
    expect(find.text('Water 250 ml'), findsOneWidget);
  });

  testWidgets('runs a workout set with the rest timer', (tester) async {
    final server = await lifeApp(
      tester,
      seed: (s) => s.life.addWorkout(
        'Push day',
        exercises: [
          {
            'exerciseId': 'bench-press',
            'name': 'Bench press',
            'notes': '',
            'restSec': 90,
            'sets': [
              {'reps': null, 'weightKg': null, 'done': false},
            ],
          },
        ],
      ),
    );
    await openMenuItem(tester, 'menu-fitness');
    await tester.tap(find.byKey(const Key('fitness-today-workout')));
    // The workout screen ticks every second, so it never settles.
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump(const Duration(milliseconds: 500));

    await tester.tap(find.byKey(const Key('workout-start')));
    await tester.pump(const Duration(milliseconds: 200));
    expect(server.life.workouts.single['status'], 'in_progress');
    expect(find.byKey(const Key('workout-clock')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('set-0-0-reps')), '8');
    await tester.enterText(find.byKey(const Key('set-0-0-kg')), '60');
    await tester.tap(find.byKey(const Key('set-0-0-done')));
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byKey(const Key('rest-timer')), findsOneWidget);
    expect(find.textContaining('estimated 1RM 76 kg'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 700));
    final set =
        ((server.life.workouts.single['exercises']! as List).single
                as Map)['sets']
            as List;
    expect(set.single, containsPair('reps', 8));
    expect(set.single, containsPair('done', true));

    await tester.tap(find.byKey(const Key('workout-finish')));
    await tester.pumpAndSettle();
    expect(server.life.workouts.single['status'], 'completed');
  });

  testWidgets('syncs health data from the phone', (tester) async {
    final health = FakeHealth();
    final server = await lifeApp(
      tester,
      overrides: [healthAdapterProvider.overrideWithValue(health)],
    );
    await openMenuItem(tester, 'menu-fitness');
    await tester.tap(find.text('Health'));
    await tester.pumpAndSettle();
    await tapVisible(tester, find.byKey(const Key('health-type-heart_rate')));
    await tapVisible(tester, find.byKey(const Key('health-sync')));

    expect(health.asked.single.contains('heart_rate'), isFalse);
    final sent = server.life.healthSyncs.single;
    expect(sent['deviceId'], 'device-1');
    expect(sent['platform'], 'health_connect');
    expect((sent['days']! as List).single, containsPair('steps', 9100));
    expect(
      find.text('Synced 1 days, 0 workouts and 1 body entries.'),
      findsOneWidget,
    );
    await tester.scrollUntilVisible(
      find.text('Disconnect'),
      200,
      scrollable: find.byType(Scrollable).last,
    );
    expect(find.textContaining('Last sync'), findsOneWidget);
  });

  testWidgets('creates a trip, fills a checklist and adds an expense', (
    tester,
  ) async {
    final server = await lifeApp(tester);
    await openMenuItem(tester, 'menu-travel');
    await tester.tap(find.byKey(const Key('travel-new-trip')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('trip-name')), 'Lisbon');
    await tester.tap(find.byKey(const Key('trip-create')));
    await tester.pumpAndSettle();
    expect(server.life.trips.single['name'], 'Lisbon');

    await tester.tap(find.text('Checklists'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('checklist-template-essentials')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Passport or ID'));
    await tester.pumpAndSettle();
    final items =
        ((server.life.trips.single['checklists']! as List).single
                as Map)['items']
            as List;
    expect(items.first, containsPair('done', true));
    expect(find.textContaining('1 of '), findsOneWidget);

    await tester.tap(find.text('Budget'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('expense-add')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('expense-amount')), '40');
    await tester.enterText(find.byKey(const Key('expense-share')), '50');
    await tester.tap(find.byKey(const Key('expense-save')));
    await tester.pumpAndSettle();
    expect(
      find.text("Your share can't be more than the amount."),
      findsOneWidget,
    );
    await tester.enterText(find.byKey(const Key('expense-share')), '20');
    await tester.enterText(find.byKey(const Key('expense-what')), 'Dinner');
    await tester.tap(find.byKey(const Key('expense-save')));
    await tester.pumpAndSettle();
    expect(server.life.expenses.single, containsPair('amount', 4000));
    expect(server.life.expenses.single, containsPair('personalShare', 2000));
    expect(find.text('Dinner'), findsOneWidget);
  });

  testWidgets('a maps link shared into the app becomes a place', (
    tester,
  ) async {
    final shares = StreamController<String>();
    addTearDown(shares.close);
    final server = await lifeApp(
      tester,
      overrides: [sharedTextProvider.overrideWithValue(shares.stream)],
    );
    shares.add(
      'Eiffel Tower https://www.google.com/maps/place/Eiffel+Tower/@48.8583701,2.2944813,17z',
    );
    await tester.pumpAndSettle();
    expect(find.text('Position read from the link.'), findsOneWidget);
    await tapVisible(tester, find.byKey(const Key('place-save')));
    final place = server.life.places.single;
    expect(place['name'], 'Eiffel Tower');
    expect(place['kind'], 'point');
    expect(place['lat'], 48.8583701);
  });

  testWidgets(
    'adds a milestone, opens it from the Realm, and turns a goal step into a task',
    (tester) async {
      final server = await lifeApp(
        tester,
        seed: (s) => s.life.addMilestone('Graduated', 'education'),
      );
      await openMenuItem(tester, 'menu-journey');

      await tapVisible(tester, find.byKey(const Key('realm-academy')));
      expect(find.text('Graduated'), findsWidgets);
      await tester.tap(find.text('Graduated').last);
      await tester.pumpAndSettle();
      expect(find.text('Milestone'), findsOneWidget);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('journey-add-milestone')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('milestone-title')),
        'First marathon',
      );
      await tapVisible(tester, find.byKey(const Key('milestone-save')));
      expect(
        server.life.milestones.map((m) => m['title']),
        contains('First marathon'),
      );

      await tester.tap(find.byKey(const Key('journey-new-goal')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('goal-title')),
        'Learn Portuguese',
      );
      await tapVisible(tester, find.byKey(const Key('goal-step')));
      await tester.enterText(
        find.byKey(const Key('goal-step')),
        'Book a course',
      );
      await tapVisible(tester, find.byKey(const Key('goal-step-add')));
      final make = find.textContaining('Make a task');
      await tapVisible(tester, make);
      expect(server.life.tasksMade, hasLength(1));
      expect(server.life.goals.single['title'], 'Learn Portuguese');
      expect(find.text('Task'), findsOneWidget);
    },
  );
}
