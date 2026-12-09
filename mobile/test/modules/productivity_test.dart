import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/modules/productivity/format.dart';

import 'auth/auth_flow_test.dart' show pumpApp;
import 'auth/fake_server.dart';

Future<FakeServer> signedIn(
  WidgetTester tester, [
  void Function(FakeServer)? seed,
]) async {
  final server = FakeServer(onboarded: true);
  seed?.call(server);
  await pumpApp(tester, server, storedToken: server.issueToken());
  return server;
}

Future<void> openFromMenu(WidgetTester tester, String key) async {
  await tester.tap(find.text('Menu'));
  await tester.pumpAndSettle();
  await tester.ensureVisible(find.byKey(Key(key)));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}

void main() {
  group('format', () {
    final now = DateTime(2026, 12, 9, 13);
    test('friendly dates', () {
      expect(friendlyDate('2026-12-09', now: now), 'Today');
      expect(friendlyDate('2026-12-10', now: now), 'Tomorrow');
      expect(friendlyDate('2026-12-08', now: now), 'Yesterday');
      expect(friendlyDate('2026-12-14', now: now), 'Mon 14 Dec');
      expect(friendlyDate('2027-01-04', now: now), 'Mon 4 Jan 2027');
    });
    test('clocks follow the account format', () {
      expect(clockText('00:05', twelveHour: true), '12:05 AM');
      expect(clockText('13:30', twelveHour: true), '1:30 PM');
      expect(clockText('13:30', twelveHour: false), '13:30');
      expect(addDaysYmd('2026-12-31', 1), '2027-01-01');
    });
    test('plain text previews drop Markdown', () {
      expect(
        plainText('# Trip\n- Bring **charger** and [plan](https://x.test)'),
        'Trip Bring charger and plan',
      );
    });
  });

  testWidgets('Home shows the day and quick add puts a task in My Day', (
    tester,
  ) async {
    final server = await signedIn(tester, (s) {
      s.addTask('Pay electricity bill', inMyDay: true);
      s.addNote('Packing list', pinned: true);
      s.addNotification('Call the bank');
    });
    expect(find.text('Pay electricity bill'), findsOneWidget);
    expect(find.text('Reminders (1 unread)'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Packing list'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Packing list'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.byKey(const Key('home-quick-add')),
      -200,
      scrollable: find.byType(Scrollable).first,
    );

    await tester.enterText(
      find.byKey(const Key('home-quick-add')),
      'Book dentist',
    );
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(find.text('Book dentist'), findsOneWidget);
    expect(server.tasks.last['inMyDay'], isTrue);
  });

  testWidgets('a new note is saved when leaving the editor', (tester) async {
    final server = await signedIn(tester);
    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('Notes'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('No notes yet. Start one with New note.'), findsOneWidget);

    await tester.tap(find.byKey(const Key('new-note')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('note-title')), 'Groceries');
    await tester.enterText(find.byKey(const Key('note-body')), 'Milk **now**');
    await tester.pageBack();
    await tester.pumpAndSettle();

    expect(server.notes.single['title'], 'Groceries');
    expect(server.notes.single['body'], 'Milk **now**');
    expect(find.text('Groceries'), findsOneWidget);
    expect(find.text('Milk now'), findsOneWidget);
  });

  testWidgets('tasks can be added, completed and given subtasks', (
    tester,
  ) async {
    final server = await signedIn(tester);
    await openFromMenu(tester, 'menu-todo');

    await tester.enterText(find.byKey(const Key('task-add')), 'File taxes');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    final task = server.tasks.single;
    expect(task['inMyDay'], isTrue, reason: 'added from My Day');
    expect(find.text('File taxes'), findsOneWidget);

    await tester.tap(find.text('File taxes'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const Key('subtask-add')),
      'Find Form 16',
    );
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(find.text('Find Form 16'), findsOneWidget);
    expect(server.tasks.last['parentId'], task['id']);

    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('My Day · 0/1'), findsOneWidget);
    await tester.tap(find.byKey(Key('complete-${task['id']}')));
    await tester.pumpAndSettle();
    expect(task['completedAt'], isNotNull);
  });

  testWidgets('events created in the calendar appear in the agenda', (
    tester,
  ) async {
    final server = await signedIn(tester);
    await openFromMenu(tester, 'menu-calendar');
    expect(find.text('No events this month.'), findsOneWidget);

    await tester.tap(find.byKey(const Key('new-event')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('event-title')), 'Standup');
    await tester.ensureVisible(find.byKey(const Key('event-save')));
    await tester.tap(find.byKey(const Key('event-save')));
    await tester.pumpAndSettle();

    expect(server.events.single, containsPair('startTime', '09:00'));
    expect(server.events.single['reminderMinutes'], [10]);
    expect(find.text('Standup'), findsOneWidget);
  });

  testWidgets('notifications can be snoozed and all marked read', (
    tester,
  ) async {
    final server = await signedIn(tester, (s) {
      s.addNotification('Call the bank');
      s.addNotification('Renew passport');
    });
    await openFromMenu(tester, 'menu-notifications');
    final first = server.notifications.first['id'];

    await tester.tap(find.byKey(Key('notification-menu-$first')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Snooze 1 hour'));
    await tester.pumpAndSettle();
    expect(server.notifications.first['read'], isTrue);
    expect(server.notifications.last['read'], isFalse);

    await tester.tap(find.byKey(const Key('mark-all-read')));
    await tester.pumpAndSettle();
    expect(server.unread, 0);
  });

  testWidgets('search finds notes and tasks', (tester) async {
    await signedIn(tester, (s) {
      s.addNote('Packing list');
      s.addTask('Pack the car');
    });
    await openFromMenu(tester, 'menu-search');
    await tester.enterText(find.byKey(const Key('search-field')), 'pack');
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(find.text('Notes'), findsWidgets);
    expect(find.text('Packing list'), findsOneWidget);
    expect(find.text('Pack the car'), findsOneWidget);
  });
}
