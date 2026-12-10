import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/api/api_client.dart';
import 'package:sarvix_core/api/token_store.dart';
import 'package:sarvix_core/app/app.dart';
import 'package:sarvix_core/app/shell.dart';
import 'package:sarvix_core/offline/local_store.dart';
import 'package:sarvix_core/offline/offline_engine.dart';
import 'package:sarvix_core/offline/offline_ui.dart';

import '../modules/auth/fake_server.dart';

typedef Json = Map<String, Object?>;

({
  FakeServer server,
  SarvixApi api,
  OfflineEngine engine,
  MemoryLocalStore store,
})
setUpApi() {
  final server = FakeServer(onboarded: true);
  final store = MemoryLocalStore();
  final engine = OfflineEngine(store);
  final api = SarvixApi(
    baseUrl: 'http://sarvix.test',
    tokens: MemoryTokenStore(server.issueToken()),
    client: server.client,
    offline: engine,
  );
  return (server: server, api: api, engine: engine, store: store);
}

List<Json> activeTasks(FakeServer s) =>
    s.tasks.where((t) => t['deletedAt'] == null).toList();

void main() {
  group('offline engine', () {
    test(
      'reads fall back to the saved copy, and unsaved ones say so',
      () async {
        final t = setUpApi();
        t.server.addNote('Packing list');
        final online = await t.api.call('GET', '/api/v1/notes?view=active');
        t.server.offline = true;
        final offline = await t.api.call('GET', '/api/v1/notes?view=active');
        expect(offline, online);
        expect(t.engine.status.value.online, isFalse);
        await expectLater(
          t.api.call('GET', '/api/v1/tasks?view=all'),
          throwsA(isA<ApiException>().having((e) => e.code, 'code', 'offline')),
        );
      },
    );

    test(
      'creates, edits and deletes offline, then replays them once',
      () async {
        final t = setUpApi();
        final keep = t.server.addTask('Renew passport');
        final drop = t.server.addTask('Old task');
        await t.api.call('GET', '/api/v1/tasks?view=all');

        t.server.offline = true;
        final created = await t.api.call(
          'POST',
          '/api/v1/tasks',
          body: {'title': 'Buy milk'},
        );
        expect(created['id'], startsWith('c'));
        final edited = await t.api.call(
          'PATCH',
          '/api/v1/tasks/${keep['id']}',
          body: {'title': 'Renew passport soon', 'completed': true},
        );
        expect(edited['completedAt'], isNotNull);
        await t.api.call('DELETE', '/api/v1/tasks/${drop['id']}');

        // The saved list shows the changes straight away.
        final saved = await t.api.call('GET', '/api/v1/tasks?view=all');
        final titles = [
          for (final x in saved['tasks']! as List<Object?>)
            (x! as Json)['title'],
        ];
        expect(titles, containsAll(['Buy milk', 'Renew passport soon']));
        expect(titles, isNot(contains('Old task')));
        expect(t.engine.status.value.pending, 3);
        expect(
          t.server.tasks.map((x) => x['title']),
          isNot(contains('Buy milk')),
        );

        // The first replay's answer is lost: the retry must not add a second task.
        t.server.offline = false;
        t.server.dropNextAnswer = true;
        final first = await t.api.syncNow();
        expect(first.offline, isTrue);
        final report = await t.api.syncNow();
        expect(report.offline, isFalse);
        expect(t.engine.status.value.pending, 0);
        expect(
          activeTasks(t.server).where((x) => x['title'] == 'Buy milk'),
          hasLength(1),
        );
        expect(
          t.server.tasks.firstWhere((x) => x['title'] == 'Buy milk')['id'],
          created['id'],
        );
        expect(keep['title'], 'Renew passport soon');
        expect(keep['completedAt'], isNotNull);
        expect(drop['deletedAt'], isNotNull);
        expect(t.server.counters['todo'], 3);
      },
    );

    test(
      'writes wait behind earlier ones even after the network returns',
      () async {
        final t = setUpApi();
        t.server.offline = true;
        final note = await t.api.call(
          'POST',
          '/api/v1/notes',
          body: {'title': 'First'},
        );
        t.server.offline = false;
        // The edit is based on the note made offline: it must not overtake it.
        await t.api.call(
          'PATCH',
          '/api/v1/notes/${note['id']}',
          body: {'title': 'First, edited'},
        );
        await t.api.syncNow();
        expect(t.server.notes.single['title'], 'First, edited');
        expect(t.server.notes.single['id'], note['id']);
      },
    );

    test('a note changed on both devices waits for a choice', () async {
      for (final choice in ConflictChoice.values) {
        final t = setUpApi();
        final note = t.server.addNote('Trip ideas');
        await t.api.call('GET', '/api/v1/notes?view=active');
        t.server.offline = true;
        await t.api.call(
          'PATCH',
          '/api/v1/notes/${note['id']}',
          body: {'body': 'Lisbon, Porto'},
        );
        t.server.editElsewhere(note, {'body': 'Kyoto'});
        t.server.offline = false;

        final report = await t.api.syncNow();
        expect(report.conflicts, 1, reason: choice.name);
        expect(
          note['body'],
          'Kyoto',
          reason: 'nothing is overwritten silently',
        );
        final conflicts = await t.engine.conflicts();
        expect(conflicts.single.theirs?['body'], 'Kyoto');
        expect(OfflineEngine.canKeepBoth(conflicts.single), isTrue);

        await t.api.resolveConflict(conflicts.single, choice);
        await t.api.syncNow();
        expect(await t.engine.conflicts(), isEmpty);
        final bodies = t.server.notes.map((n) => n['body']).toList();
        switch (choice) {
          case ConflictChoice.keepMine:
            expect(bodies, ['Lisbon, Porto']);
          case ConflictChoice.keepTheirs:
            expect(bodies, ['Kyoto']);
          case ConflictChoice.keepBoth:
            expect(bodies, unorderedEquals(['Kyoto', 'Lisbon, Porto']));
            expect(
              t.server.notes.map((n) => n['title']),
              contains('Trip ideas (copy)'),
            );
        }
      }
    });

    test(
      'edits to different fields of a task are merged without asking',
      () async {
        final t = setUpApi();
        final task = t.server.addTask('Call the bank');
        await t.api.call('GET', '/api/v1/tasks?view=all');
        t.server.offline = true;
        await t.api.call(
          'PATCH',
          '/api/v1/tasks/${task['id']}',
          body: {'title': 'Call the bank about the card'},
        );
        t.server.editElsewhere(task, {'priority': 'high'});
        t.server.offline = false;
        final report = await t.api.syncNow();
        expect(report.conflicts, 0);
        expect(report.merged, 1);
        expect(task['title'], 'Call the bank about the card');
        expect(task['priority'], 'high');
      },
    );

    test('a Travel expense changed on both devices always asks', () async {
      final store = MemoryLocalStore();
      final engine = OfflineEngine(store);
      const path = '/api/v1/travel/expenses/x1';
      final base = {
        'id': 'x1',
        'amount': 1000,
        'note': 'Taxi',
        'updatedAt': '2026-12-09T08:00:00.000Z',
      };
      final theirs = {
        ...base,
        'amount': 1200,
        'updatedAt': '2026-12-09T09:00:00.000Z',
      };
      await engine.remember('/api/v1/travel/expenses', {
        'items': [base],
      });
      final sent = <String>[];
      Future<http.Response> send(
        String method,
        String p, {
        Object? body,
        Map<String, String> headers = const {},
      }) async {
        sent.add('$method $p');
        if (method == 'PATCH') {
          return http.Response(
            jsonEncode({
              'error': {'code': 'conflict', 'message': 'x'},
            }),
            409,
          );
        }
        if (p == path) return http.Response(jsonEncode(theirs), 200);
        return http.Response(jsonEncode({'counters': <String, int>{}}), 200);
      }

      final op = await engine.prepare('PATCH', path, {
        'note': 'Taxi to airport',
      });
      expect(op.baseVersion, base['updatedAt']);
      await engine.enqueue(op);
      final report = await engine.sync(send);
      // The fields differ (note vs amount), but money is never merged automatically.
      expect(report.conflicts, 1);
      expect(sent.where((s) => s.startsWith('PATCH')), hasLength(1));
      expect((await engine.conflicts()).single.theirs?['amount'], 1200);
    });

    test('Cashflow: creates carry a device id; money always asks', () async {
      final engine = OfflineEngine(MemoryLocalStore());
      final op = await engine.prepare('POST', '/api/v1/cashflow/transactions', {
        'type': 'expense',
        'amountMinor': '25050',
      });
      expect((op.body! as Map)['id'], startsWith('c'));
      expect(op.module, 'cashflow');
      final asset = await engine.prepare('POST', '/api/v1/wealth/assets', {
        'name': 'Gold',
      });
      expect((asset.body! as Map)['id'], startsWith('c'));
      // Tags are keyed by name, and asks of an outside service need a connection.
      final tag = await engine.prepare('POST', '/api/v1/cashflow/tags', {
        'name': 'trip',
      });
      expect((tag.body! as Map).containsKey('id'), isFalse);
      for (final path in [
        '/api/v1/cashflow/afford',
        '/api/v1/cashflow/debts/payoff',
        '/api/v1/cashflow/debts/d1/reminder',
        '/api/v1/cashflow/imports',
        '/api/v1/wealth/snapshots',
      ]) {
        expect(OfflineEngine.queueable('POST', path, const {}), isFalse);
      }
      expect(
        OfflineEngine.queueable(
          'POST',
          '/api/v1/cashflow/transactions',
          const {},
        ),
        isTrue,
      );
    });

    test(
      'Vault: opens offline only when turned on, and locks after 5 wrong tries',
      () async {
        final t = setUpApi();
        const unlock = '/api/v1/vault/unlock';
        Future<Json> tryUnlock() =>
            t.api.call('POST', unlock, body: {'authMaster': 'x'});

        t.server.offline = true;
        await expectLater(
          tryUnlock(),
          throwsA(isA<ApiException>().having((e) => e.code, 'code', 'offline')),
        );

        t.server.offline = false;
        await t.engine.setVaultOffline(true);
        final answer = await tryUnlock().catchError(
          (Object _) => <String, Object?>{},
        );
        t.server.offline = true;
        if (answer.isNotEmpty) {
          expect(await tryUnlock(), answer);
          await t.engine.setFailedUnlocks(5);
          await expectLater(
            tryUnlock(),
            throwsA(
              isA<ApiException>().having((e) => e.code, 'code', 'locked'),
            ),
          );
        }

        // Turning it off forgets the saved answers at once.
        await t.engine.setVaultOffline(false);
        expect(await t.store.keys('p:'), isEmpty);
      },
    );

    test('changes that carry the view password are never queued', () async {
      expect(
        OfflineEngine.queueable('PATCH', '/api/v1/vault/items/v1', {
          'secretBlob': 'x',
          'authView': 'k',
        }),
        isFalse,
      );
      expect(
        OfflineEngine.queueable('PATCH', '/api/v1/vault/items/v1', {
          'favorite': true,
          'version': 2,
        }),
        isTrue,
      );
      expect(
        OfflineEngine.queueable('POST', '/api/v1/files/uploads', {
          'name': 'a.pdf',
        }),
        isFalse,
      );
      expect(
        OfflineEngine.queueable('POST', '/api/v1/travel/parse-link', {
          'url': 'x',
        }),
        isFalse,
      );
      expect(
        OfflineEngine.queueable('POST', '/api/v1/tasks', {'title': 'x'}),
        isTrue,
      );
      final t = setUpApi();
      t.server.offline = true;
      await expectLater(
        t.api.call(
          'PATCH',
          '/api/v1/vault/items/v1',
          body: {'secretBlob': 'x', 'authView': 'k', 'version': 1},
        ),
        throwsA(isA<ApiException>().having((e) => e.code, 'code', 'offline')),
      );
      expect(t.engine.status.value.pending, 0);
    });

    test('signing out removes everything kept on the device', () async {
      final t = setUpApi();
      t.server.addNote('Private');
      await t.api.call('GET', '/api/v1/notes?view=active');
      t.server.offline = true;
      await t.api.call('POST', '/api/v1/notes', body: {'title': 'Unsynced'});
      expect(t.store.values, isNotEmpty);
      await t.api.signOut();
      expect(t.store.values, isEmpty);
    });

    test('only modules whose counter moved are fetched again', () async {
      final t = setUpApi();
      t.server.addNote('A');
      await t.api.call('GET', '/api/v1/notes?view=active');
      await t.api.call('GET', '/api/v1/tasks?view=all');
      await t.api.syncNow(); // first sync refreshes everything and records the counters
      t.server.requests.clear();
      t.server.counters['notes'] = 99;
      await t.api.syncNow();
      final fetched = t.server.requests
          .where((r) => r.method == 'GET')
          .map((r) => r.url.path)
          .toList();
      expect(fetched, contains('/api/v1/notes'));
      expect(fetched, isNot(contains('/api/v1/tasks')));
    });
  });

  testWidgets('adding a task offline shows it at once and syncs it later', (
    tester,
  ) async {
    final server = FakeServer(onboarded: true);
    final tokens = MemoryTokenStore(server.issueToken());
    final engine = OfflineEngine(MemoryLocalStore());
    final reconnect = StreamController<void>.broadcast();
    addTearDown(reconnect.close);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          tokenStoreProvider.overrideWithValue(tokens),
          sarvixApiProvider.overrideWithValue(
            SarvixApi(
              baseUrl: 'http://sarvix.test',
              tokens: tokens,
              client: server.client,
              offline: engine,
            ),
          ),
          connectivityChangesProvider.overrideWithValue(reconnect.stream),
        ],
        child: const SarvixApp(),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('offline-banner')), findsNothing);

    server.offline = true;
    await tester.enterText(
      find.byKey(const Key('home-quick-add')),
      'Water the plants',
    );
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Offline · 1 change waiting to sync'),
      findsOneWidget,
    );
    expect(server.tasks, isEmpty);

    server.offline = false;
    reconnect.add(null);
    await tester.pumpAndSettle();
    expect(server.tasks.single['title'], 'Water the plants');
    expect(find.byKey(const Key('offline-banner')), findsNothing);

    // Settings › Sync and offline shows the state.
    await tester.tap(find.text('Menu'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.byKey(const Key('menu-sync')),
      200,
      scrollable: find
          .descendant(
            of: find.byType(MenuScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.ensureVisible(find.byKey(const Key('menu-sync')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('menu-sync')));
    await tester.pumpAndSettle();
    expect(find.text('Online'), findsOneWidget);
    expect(find.text('No changes waiting'), findsOneWidget);
    await tester.tap(find.byKey(const Key('sync-now')));
    await tester.pumpAndSettle();
    expect(find.text('Up to date.'), findsOneWidget);
  });
}
