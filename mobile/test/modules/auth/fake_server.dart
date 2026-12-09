import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// In-memory stand-in for the Sarvix API, matching the server's responses
/// closely enough to drive the app's flows in widget tests.
class FakeServer {
  FakeServer({this.twoFactor = false, this.onboarded = false});

  final bool twoFactor;
  bool onboarded;

  static const email = 'asha@example.test';
  static const password = 'correct horse battery';
  static const totp = '123456';
  static const challengeCookie = 'better-auth.two_factor=challenge-xyz';

  final validTokens = <String>{};
  final requests = <http.Request>[];
  int _issued = 0;

  String name = 'Asha Rao';
  Map<String, Object?> settings = {
    'country': null,
    'currency': null,
    'locale': 'en-IN',
    'timeZone': 'UTC',
    'dateFormat': 'DD/MM/YYYY',
    'timeFormat': '24h',
    'weekStart': 1,
    'theme': 'system',
  };

  String issueToken() {
    final token = 'token-${++_issued}';
    validTokens.add(token);
    return token;
  }

  late final client = MockClient((request) async {
    requests.add(request);
    final body = request.body.isEmpty
        ? const <String, Object?>{}
        : jsonDecode(request.body) as Map<String, Object?>;
    final bearer = request.headers['authorization']?.replaceFirst(
      'Bearer ',
      '',
    );
    final signedIn = bearer != null && validTokens.contains(bearer);

    http.Response json(
      Object? data, [
      int status = 200,
      Map<String, String>? h,
    ]) => http.Response(
      jsonEncode(data),
      status,
      headers: {'content-type': 'application/json', ...?h},
    );

    switch ((request.method, request.url.path)) {
      case ('POST', '/api/auth/sign-in/email'):
        if (body['email'] != email || body['password'] != password) {
          return json({
            'code': 'INVALID_EMAIL_OR_PASSWORD',
            'message': 'Invalid email or password',
          }, 401);
        }
        if (twoFactor) {
          return json(
            {'twoFactorRedirect': true},
            200,
            {
              // package:http joins multiple Set-Cookie headers with commas.
              'set-cookie':
                  '$challengeCookie; Path=/; HttpOnly; Expires=Wed, 09 Dec 2026 10:00:00 GMT, '
                  'better-auth.session_data=; Max-Age=0; Path=/',
            },
          );
        }
        return json({'redirect': false}, 200, {'set-auth-token': issueToken()});
      case ('POST', '/api/auth/two-factor/verify-totp'):
        if (!(request.headers['cookie'] ?? '').contains(challengeCookie)) {
          return json({
            'code': 'INVALID_TWO_FACTOR_COOKIE',
            'message': 'x',
          }, 401);
        }
        if (body['code'] != totp) {
          return json({'code': 'INVALID_CODE', 'message': 'Invalid code'}, 401);
        }
        return json({'token': 'x'}, 200, {'set-auth-token': issueToken()});
      case ('POST', '/api/auth/sign-up/email'):
        return json({'token': null});
      case ('POST', '/api/auth/request-password-reset'):
        return json({'status': true});
      case ('POST', '/api/auth/sign-out'):
        validTokens.remove(bearer);
        return json({'success': true});
      case ('GET', '/api/v1/regions'):
        return json({
          'regions': [
            {
              'country': 'IN',
              'name': 'India',
              'currency': 'INR',
              'locale': 'en-IN',
              'timeZone': 'Asia/Kolkata',
              'dateFormat': 'DD/MM/YYYY',
              'timeFormat': '12h',
              'weekStart': 1,
            },
            {
              'country': 'US',
              'name': 'United States',
              'currency': 'USD',
              'locale': 'en-US',
              'timeZone': 'America/New_York',
              'dateFormat': 'MM/DD/YYYY',
              'timeFormat': '12h',
              'weekStart': 0,
            },
          ],
        });
      case ('GET', '/api/v1/me'):
        if (!signedIn) {
          return json({
            'error': {'code': 'unauthenticated', 'message': 'Sign in'},
          }, 401);
        }
        return json(_me());
      case ('PATCH', '/api/v1/me/settings'):
        if (!signedIn) {
          return json({
            'error': {'code': 'unauthenticated', 'message': 'x'},
          }, 401);
        }
        final update = Map.of(body);
        if (update.remove('displayName') case final String n) name = n;
        if (update.remove('completeOnboarding') == true) {
          if (update['country'] == null) {
            return json({
              'error': {
                'code': 'onboarding_incomplete',
                'message': 'Choose a country',
              },
            }, 400);
          }
          onboarded = true;
        }
        settings.addAll(update);
        return json(_me()['settings']);
    }
    if (request.url.path.startsWith('/api/v1/') && signedIn) {
      final handled = _productivity(request, body);
      if (handled != null) {
        final (status, data) = handled;
        return status == 204 ? http.Response('', 204) : json(data, status);
      }
    }
    return json({'message': 'not found'}, 404);
  });

  // --- Phase 2: an in-memory store for notes, tasks, events, notifications.

  static const today = '2026-12-09';
  int _ids = 0;
  String _id(String prefix) => '$prefix${++_ids}';
  final notes = <Map<String, Object?>>[];
  final tasks = <Map<String, Object?>>[];
  final events = <Map<String, Object?>>[];
  final notifications = <Map<String, Object?>>[];

  Map<String, Object?> addNote(String title, {bool pinned = false}) {
    final note = <String, Object?>{
      'id': _id('n'),
      'title': title,
      'body': '',
      'checklist': <Object?>[],
      'color': 'default',
      'tags': <Object?>[],
      'pinned': pinned,
      'remindAt': null,
      'archived': false,
      'deletedAt': null,
      'createdAt': '2026-12-09T08:00:00.000Z',
      'updatedAt': '2026-12-09T08:00:00.000Z',
    };
    notes.add(note);
    return note;
  }

  Map<String, Object?> addTask(
    String title, {
    bool inMyDay = false,
    String? dueDate,
    String? parentId,
  }) {
    final task = <String, Object?>{
      'id': _id('t'),
      'parentId': parentId,
      'title': title,
      'notes': '',
      'priority': 'none',
      'tags': <Object?>[],
      'startDate': null,
      'dueDate': dueDate,
      'dueTime': null,
      'inMyDay': inMyDay,
      'remindAt': null,
      'recurrence': null,
      'completedAt': null,
      'deletedAt': null,
    };
    tasks.add(task);
    return task;
  }

  Map<String, Object?> addNotification(String title) {
    final n = <String, Object?>{
      'id': _id('m'),
      'kind': 'reminder',
      'title': title,
      'body': 'Due today',
      'link': '/todo',
      'sourceType': 'task',
      'sourceId': 'x',
      'canSnooze': true,
      'read': false,
      'createdAt': '2026-12-09T08:30:00.000Z',
    };
    notifications.add(n);
    return n;
  }

  Map<String, Object?> _task(Map<String, Object?> t) => {
    ...t,
    'overdue': false,
    'subtasks': [
      for (final s in tasks)
        if (s['parentId'] == t['id'] && s['deletedAt'] == null) s,
    ],
  };

  bool _inView(Map<String, Object?> t, String view) {
    if (t['parentId'] != null) return false;
    final deleted = t['deletedAt'] != null;
    final done = t['completedAt'] != null;
    return switch (view) {
      'deleted' => deleted,
      'completed' => !deleted && done,
      'myday' => !deleted && t['inMyDay'] == true,
      'today' => !deleted && !done && t['dueDate'] == today,
      'inbox' => !deleted && !done && t['dueDate'] == null,
      _ => !deleted && !done,
    };
  }

  Map<String, Object?> _occurrence(Map<String, Object?> e) => {
    'key': '${e['id']}:${e['startDate']}',
    'eventId': e['id'],
    'calendarId': 'c1',
    'title': e['title'],
    'location': e['location'],
    'color': 'blue',
    'allDay': e['allDay'],
    'startDate': e['startDate'],
    'endDate': e['endDate'],
    'startsAt': '${e['startDate']}T${e['startTime'] ?? '00:00'}:00.000Z',
    'endsAt': '${e['endDate']}T${e['endTime'] ?? '23:59'}:00.000Z',
    'recurring': e['recurrence'] != null,
  };

  int get unread => notifications.where((n) => n['read'] == false).length;

  /// Returns (status, body) for a handled Phase 2 route, else null.
  (int, Object?)? _productivity(
    http.Request request,
    Map<String, Object?> body,
  ) {
    final seg = request.url.pathSegments.skip(2).toList(); // after api/v1
    final q = request.url.queryParameters;
    final method = request.method;
    Map<String, Object?>? find(List<Map<String, Object?>> list, String id) =>
        list.where((e) => e['id'] == id).firstOrNull;

    switch ((method, seg)) {
      case ('GET', ['home']):
        final open = tasks.where((t) => _inView(t, 'all'));
        return (
          200,
          {
            'today': today,
            'events': [
              for (final e in events)
                if (e['startDate'] == today) _occurrence(e),
            ],
            'myDay': [
              for (final t in tasks)
                if (_inView(t, 'myday')) _task(t),
            ],
            'dueToday': [
              for (final t in open)
                if (t['dueDate'] == today) _task(t),
            ],
            'overdueCount': 0,
            'pinnedNotes': [
              for (final n in notes)
                if (n['pinned'] == true && n['deletedAt'] == null) n,
            ],
            'notifications': notifications
                .where((n) => n['read'] == false)
                .take(3)
                .toList(),
            'unreadCount': unread,
          },
        );
      case ('GET', ['search']):
        final term = (q['q'] ?? '').toLowerCase();
        return (
          200,
          {
            'query': term,
            'hits': [
              for (final n in notes)
                if ((n['title']! as String).toLowerCase().contains(term))
                  {
                    'type': 'note',
                    'id': n['id'],
                    'title': n['title'],
                    'snippet': n['body'],
                    'link': '/notes/${n['id']}',
                    'date': today,
                  },
              for (final t in tasks)
                if ((t['title']! as String).toLowerCase().contains(term))
                  {
                    'type': 'task',
                    'id': t['id'],
                    'title': t['title'],
                    'snippet': '',
                    'link': '/todo',
                    'date': t['dueDate'],
                  },
            ],
          },
        );
      case ('GET', ['notes']):
        final view = q['view'] ?? 'active';
        final term = (q['q'] ?? '').toLowerCase();
        return (
          200,
          {
            'notes': [
              for (final n in notes)
                if ((view == 'deleted') == (n['deletedAt'] != null) &&
                    (view == 'deleted' ||
                        (view == 'archived') == (n['archived'] == true)) &&
                    (n['title']! as String).toLowerCase().contains(term))
                  n,
            ],
            'tags': <Object?>[],
          },
        );
      case ('POST', ['notes']):
        final note = addNote((body['title'] as String?) ?? '');
        note.addAll(body);
        return (201, note);
      case ('PATCH', ['notes', final id]):
        final note = find(notes, id);
        if (note == null) {
          return (
            404,
            {
              'error': {'code': 'not_found', 'message': 'Note not found'},
            },
          );
        }
        note.addAll(body);
        return (200, note);
      case ('DELETE', ['notes', final id]):
        find(notes, id)?['deletedAt'] = '2026-12-09T09:00:00.000Z';
        return (204, null);
      case ('GET', ['tasks']):
        final view = q['view'] ?? 'all';
        return (
          200,
          {
            'today': today,
            'tasks': [
              for (final t in tasks)
                if (_inView(t, view)) _task(t),
            ],
            'counts': {
              for (final v in [
                'myday',
                'inbox',
                'today',
                'upcoming',
                'overdue',
                'all',
                'completed',
                'deleted',
              ])
                v: tasks.where((t) => _inView(t, v)).length,
            },
          },
        );
      case ('POST', ['tasks']):
        final task = addTask(
          body['title']! as String,
          inMyDay: body['inMyDay'] == true,
          dueDate: body['dueDate'] as String?,
          parentId: body['parentId'] as String?,
        );
        return (201, _task(task));
      case ('GET', ['tasks', final id]):
        final task = find(tasks, id);
        return task == null
            ? (
                404,
                {
                  'error': {'code': 'not_found', 'message': 'Task not found'},
                },
              )
            : (200, _task(task));
      case ('PATCH', ['tasks', final id]):
        final task = find(tasks, id)!;
        final update = Map.of(body);
        if (update.remove('completed') case final bool done) {
          task['completedAt'] = done ? '2026-12-09T09:00:00.000Z' : null;
        }
        task.addAll(update);
        return (200, _task(task));
      case ('DELETE', ['tasks', final id]):
        find(tasks, id)?['deletedAt'] = '2026-12-09T09:00:00.000Z';
        return (204, null);
      case ('GET', ['events']):
        final from = q['from']!, to = q['to']!;
        return (
          200,
          {
            'from': from,
            'to': to,
            'timeZone': 'UTC',
            'occurrences': [
              for (final e in events)
                if ((e['startDate']! as String).compareTo(to) < 0 &&
                    (e['endDate']! as String).compareTo(from) >= 0)
                  _occurrence(e),
            ],
          },
        );
      case ('POST', ['events']):
        final event = {
          'id': _id('e'),
          'location': null,
          'recurrence': null,
          ...body,
        };
        events.add(event);
        return (201, event);
      case ('DELETE', ['events', final id]):
        events.removeWhere((e) => e['id'] == id);
        return (204, null);
      case ('GET', ['notifications']):
        return (200, {'notifications': notifications, 'unreadCount': unread});
      case ('POST', ['notifications', 'read-all']):
        for (final n in notifications) {
          n['read'] = true;
        }
        return (204, null);
      case ('PATCH', ['notifications', final id]):
        find(notifications, id)!['read'] = body['read'];
        return (200, find(notifications, id));
      case ('POST', ['notifications', final id, 'snooze']):
        find(notifications, id)!['read'] = true;
        return (200, {'fireAt': '2026-12-09T10:00:00.000Z'});
      case ('DELETE', ['notifications', final id]):
        notifications.removeWhere((n) => n['id'] == id);
        return (204, null);
    }
    return null;
  }

  Map<String, Object?> _me() => {
    'user': {
      'id': 'u1',
      'name': name,
      'email': email,
      'emailVerified': true,
      'twoFactorEnabled': twoFactor,
      'createdAt': '2026-12-09T00:00:00.000Z',
    },
    'settings': {...settings, 'onboardingCompleted': onboarded},
  };
}
