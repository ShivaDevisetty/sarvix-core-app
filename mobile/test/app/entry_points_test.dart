import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/api/api_client.dart';
import 'package:sarvix_core/api/productivity.dart';
import 'package:sarvix_core/api/token_store.dart';
import 'package:sarvix_core/app/app.dart';
import 'package:sarvix_core/app/entry_points.dart';
import 'package:sarvix_core/offline/local_store.dart';
import 'package:sarvix_core/offline/offline_engine.dart';
import 'package:sarvix_core/offline/offline_ui.dart';

import '../modules/auth/fake_server.dart';

class FakeEntrySource implements EntrySource {
  FakeEntrySource([this.launch]);
  final Uri? launch;
  final controller = StreamController<Uri>.broadcast();
  @override
  Future<Uri?> initial() async => launch;
  @override
  Stream<Uri> get links => controller.stream;
  @override
  void dispose() => controller.close();
}

HomeData home({
  List<Map<String, Object?>> events = const [],
  List<Map<String, Object?>> tasks = const [],
}) => HomeData.fromJson({
  'today': '2026-12-10',
  'events': [
    for (final e in events)
      {
        'key': '${e['id']}:2026-12-10',
        'eventId': e['id'],
        'title': e['title'],
        'location': null,
        'color': 'blue',
        'allDay': false,
        'startDate': '2026-12-10',
        'endDate': '2026-12-10',
        'startsAt': '2026-12-10T09:00:00.000Z',
        'endsAt': '2026-12-10T10:00:00.000Z',
        'recurring': false,
      },
  ],
  'myDay': [
    for (final t in tasks)
      {
        'id': t['id'],
        'title': t['title'],
        'notes': '',
        'priority': 'none',
        'tags': <String>[],
        'inMyDay': true,
        'completedAt': t['completedAt'],
        'subtasks': <Object>[],
        'overdue': false,
        'createdAt': '2026-12-10T08:00:00.000Z',
        'updatedAt': '2026-12-10T08:00:00.000Z',
      },
  ],
  'dueToday': <Object>[],
  'overdueCount': 0,
  'pinnedNotes': <Object>[],
  'notifications': <Object>[],
  'unreadCount': 0,
});

void main() {
  test('sarvix:// links map to actions; anything else is ignored', () {
    expect(parseEntry(Uri.parse('sarvix://task/new')), EntryAction.addTask);
    expect(parseEntry(Uri.parse('sarvix://note/new')), EntryAction.newNote);
    expect(
      parseEntry(Uri.parse('sarvix://expense/new')),
      EntryAction.addExpense,
    );
    expect(parseEntry(Uri.parse('sarvix://today')), EntryAction.today);
    expect(parseEntry(Uri.parse('sarvix://calendar')), EntryAction.calendar);
    expect(parseEntry(Uri.parse('sarvix://vault')), EntryAction.vault);
    expect(parseEntry(Uri.parse('sarvix://search')), EntryAction.search);
    expect(parseEntry(Uri.parse('sarvix://vault/items/v1/reveal')), isNull);
    expect(parseEntry(Uri.parse('https://example.com/task/new')), isNull);
  });

  test('widgets show counts only unless titles are turned on', () {
    final h = home(
      events: [
        {'id': 'e1', 'title': 'Dentist'},
      ],
      tasks: [
        {'id': 't1', 'title': 'Call bank'},
        {
          'id': 't2',
          'title': 'Done already',
          'completedAt': '2026-12-10T09:00:00.000Z',
        },
      ],
    );
    final hidden = widgetSummary(h, showTitles: false);
    expect(hidden['summary'], '1 event · 1 task today');
    expect([hidden['line1'], hidden['line2'], hidden['line3']], ['', '', '']);
    final shown = widgetSummary(h, showTitles: true);
    expect(
      [shown['line1'], shown['line2'], shown['line3']],
      ['Dentist', 'Call bank', ''],
    );
    expect(
      widgetSummary(home(), showTitles: true)['summary'],
      'No events · No tasks today',
    );
  });

  Future<(FakeServer, FakeEntrySource)> pumpApp(
    WidgetTester tester, {
    Uri? launch,
  }) async {
    final server = FakeServer(onboarded: true);
    final tokens = MemoryTokenStore(server.issueToken());
    final source = FakeEntrySource(launch);
    addTearDown(source.dispose);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          tokenStoreProvider.overrideWithValue(tokens),
          sarvixApiProvider.overrideWithValue(
            SarvixApi(
              baseUrl: 'http://sarvix.test',
              tokens: tokens,
              client: server.client,
              offline: OfflineEngine(MemoryLocalStore()),
            ),
          ),
          connectivityChangesProvider.overrideWithValue(const Stream.empty()),
          entrySourceProvider.overrideWithValue(source),
        ],
        child: const SarvixApp(),
      ),
    );
    await tester.pumpAndSettle();
    return (server, source);
  }

  testWidgets('a shortcut or tile opens Add task and saves to My Day', (
    tester,
  ) async {
    final (server, source) = await pumpApp(tester);
    source.controller.add(Uri.parse('sarvix://task/new'));
    await tester.pumpAndSettle();
    expect(find.text('Add to My Day'), findsWidgets);
    await tester.enterText(
      find.byKey(const Key('quick-entry-title')),
      'Buy stamps',
    );
    await tester.tap(find.byKey(const Key('quick-entry-save')));
    await tester.pumpAndSettle();
    expect(server.tasks.single['title'], 'Buy stamps');
    expect(server.tasks.single['inMyDay'], isTrue);
    expect(find.byKey(const Key('quick-entry-title')), findsNothing);
  });

  testWidgets('a link the app was opened with is handled once it starts', (
    tester,
  ) async {
    final (server, _) = await pumpApp(
      tester,
      launch: Uri.parse('sarvix://note/new'),
    );
    expect(find.text('New note'), findsOneWidget);
    await tester.enterText(
      find.byKey(const Key('quick-entry-title')),
      'Gift ideas',
    );
    await tester.enterText(
      find.byKey(const Key('quick-entry-body')),
      'Book, scarf',
    );
    await tester.tap(find.byKey(const Key('quick-entry-save')));
    await tester.pumpAndSettle();
    expect(server.notes.single['title'], 'Gift ideas');
  });

  testWidgets('the Vault link opens the Vault tab, which asks to unlock', (
    tester,
  ) async {
    final (_, source) = await pumpApp(tester);
    source.controller.add(Uri.parse('sarvix://vault'));
    await tester.pumpAndSettle();
    final bar = tester.widget<NavigationBar>(find.byType(NavigationBar));
    expect(bar.selectedIndex, 3);
  });

  testWidgets('the expense link opens Quick Expense on the Cashflow tab', (
    tester,
  ) async {
    final (server, source) = await pumpApp(tester);
    final account = server.cashflow.addAccount('HDFC', opening: '1000000');
    source.controller.add(Uri.parse('sarvix://expense/new'));
    await tester.pumpAndSettle();
    final bar = tester.widget<NavigationBar>(find.byType(NavigationBar));
    expect(bar.selectedIndex, 2);
    expect(find.text('Quick expense'), findsOneWidget);
    for (final k in ['2', '5', '0']) {
      await tester.tap(find.byKey(Key('key-$k')));
    }
    await tester.tap(find.byKey(const Key('key-.')));
    await tester.tap(find.byKey(const Key('key-5')));
    await tester.pump();
    expect(find.text('250.5 INR'), findsOneWidget);
    await tester.tap(find.byKey(const Key('quick-save')));
    await tester.pumpAndSettle();
    final t = server.cashflow.txns.single;
    expect(t['type'], 'expense');
    expect(t['amountMinor'], '-25050');
    expect(t['accountId'], account['id']);
    expect(find.text('Quick expense'), findsNothing);
  });
}
