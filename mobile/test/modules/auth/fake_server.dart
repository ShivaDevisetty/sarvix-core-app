import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import '../life/fake_life.dart';
import '../vault/fake_vault.dart';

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

  final vault = FakeVault();
  final life = FakeLife();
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
    // Upload chunks are raw bytes; only JSON bodies are decoded.
    final isJson =
        request.headers['content-type']?.startsWith('application/json') ??
        false;
    final body = !isJson || request.body.isEmpty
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
    if (request.url.host == uploadHost) return _chunk(request);
    if (request.url.path.startsWith('/api/v1/') && signedIn) {
      final raw = _content(request);
      if (raw != null) return raw;
      final handled =
          _productivity(request, body) ??
          _files(request, body) ??
          life.handle(request, body) ??
          vault.handle(request, body);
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

  // --- Phase 3: storage connection, files, folders, links and uploads.

  static const uploadHost = 'upload.example.test';
  Map<String, Object?>? storage;
  final files = <Map<String, Object?>>[];
  final folders = <Map<String, Object?>>[];
  final links = <(String, String, String)>[]; // (fileId, module, recordId)
  final blobs = <String, List<int>>{}; // fileId -> bytes
  final _pendingAttach = <String, (String, String)>{};

  void connectStorage([String provider = 'dev']) => storage = {
    'provider': provider,
    'accountEmail': 'Development storage',
    'status': 'connected',
    'quotaUsed': 0,
    'quotaTotal': 1073741824,
    'syncedAt': null,
    'connectedAt': '2026-12-09T08:00:00.000Z',
  };

  Map<String, Object?> addFile(
    String name, {
    List<int> bytes = const [1, 2, 3],
    String category = 'document',
    String? folderId,
  }) {
    final id = _id('f');
    final file = <String, Object?>{
      'id': id,
      'name': name,
      'mimeType': 'application/octet-stream',
      'category': category,
      'size': bytes.length,
      'sha256': 'sha-$id',
      'folderId': folderId,
      'status': 'ready',
      'hidden': false,
      'deletedAt': null,
      'lastOpenedAt': null,
      'createdAt': '2026-12-09T08:00:00.000Z',
      'updatedAt': '2026-12-09T08:00:00.000Z',
    };
    files.add(file);
    blobs[id] = bytes;
    return file;
  }

  Map<String, Object?> _file(Map<String, Object?> f) => {
    ...f,
    'linkCount': links.where((l) => l.$1 == f['id']).length,
  };

  http.Response _chunk(http.Request request) {
    final id = request.url.pathSegments.last;
    final range = RegExp(r'bytes (\d+)-(\d+)/(\d+)')
        .firstMatch(request.headers['content-range'] ?? '')!;
    blobs.putIfAbsent(id, () => []).addAll(request.bodyBytes);
    final end = int.parse(range.group(2)!);
    final total = int.parse(range.group(3)!);
    if (end + 1 < total) {
      return http.Response('', 308, headers: {'range': 'bytes=0-$end'});
    }
    return http.Response(jsonEncode({'id': 'p-$id'}), 201);
  }

  http.Response? _content(http.Request request) {
    final seg = request.url.pathSegments.skip(2).toList();
    if (request.method != 'GET' ||
        seg.length != 3 ||
        seg[0] != 'files' ||
        seg[2] != 'content') {
      return null;
    }
    final bytes = blobs[seg[1]];
    return bytes == null
        ? http.Response('', 404)
        : http.Response.bytes(bytes, 200);
  }

  (int, Object?)? _files(http.Request request, Map<String, Object?> body) {
    final seg = request.url.pathSegments.skip(2).toList();
    final q = request.url.queryParameters;
    Map<String, Object?>? file(String id) =>
        files.where((f) => f['id'] == id).firstOrNull;
    (int, Object?) error(int status, String code, String message) => (
      status,
      {
        'error': {'code': code, 'message': message},
      },
    );

    switch ((request.method, seg)) {
      case ('GET', ['storage']):
        return (
          200,
          {
            'connection': storage,
            'providers': [
              {'id': 'google', 'available': false},
              {'id': 'onedrive', 'available': false},
              {'id': 'dev', 'available': true},
            ],
          },
        );
      case ('POST', ['storage', 'connect']):
        connectStorage(body['provider']! as String);
        return (200, {'url': 'http://localhost:3000/files'});
      case ('GET', ['files']):
        final view = q['view'] ?? 'all';
        final query = q['q']?.toLowerCase();
        final list = files.where((f) {
          if (f['status'] != 'ready' && f['status'] != 'missing') return false;
          final deleted = f['deletedAt'] != null;
          if (view == 'trash') return deleted;
          if (deleted) return false;
          if (view == 'hidden') return f['hidden'] == true;
          if (f['hidden'] == true) return false;
          if (query != null) {
            return (f['name']! as String).toLowerCase().contains(query);
          }
          return view != 'all' || f['folderId'] == q['folderId'];
        });
        final inFolders = view == 'all' && query == null;
        return (
          200,
          {
            'files': [for (final f in list) _file(f)],
            'folders': [
              if (inFolders)
                for (final d in folders)
                  if (d['parentId'] == q['folderId'])
                    {
                      ...d,
                      'fileCount': files
                          .where(
                            (f) =>
                                f['folderId'] == d['id'] &&
                                f['deletedAt'] == null,
                          )
                          .length,
                    },
            ],
            'path': [
              for (final d in folders)
                if (inFolders && d['id'] == q['folderId'])
                  {'id': d['id'], 'name': d['name']},
            ],
            'nextCursor': null,
          },
        );
      case ('POST', ['files', 'folders']):
        final folder = <String, Object?>{
          'id': _id('d'),
          'name': body['name'],
          'parentId': body['parentId'],
          'module': null,
        };
        folders.add(folder);
        return (201, {...folder, 'fileCount': 0});
      case ('POST', ['files', 'uploads']):
        final attach = body['attachTo'] as Map<String, Object?>?;
        final target = attach == null
            ? null
            : (attach['module']! as String, attach['recordId']! as String);
        final same = files
            .where(
              (f) =>
                  f['sha256'] == body['sha256'] &&
                  f['status'] == 'ready' &&
                  f['deletedAt'] == null,
            )
            .firstOrNull;
        if (same != null && body['allowDuplicate'] != true) {
          if (target != null) {
            links.add((same['id']! as String, target.$1, target.$2));
          }
          return (200, {'kind': 'duplicate', 'file': _file(same)});
        }
        final f = addFile(body['name']! as String, bytes: const [])
          ..['status'] = 'uploading'
          ..['size'] = body['size']
          ..['sha256'] = body['sha256']
          ..['folderId'] = body['folderId']
          ..['category'] = (body['mimeType']! as String).startsWith('image/')
              ? 'image'
              : 'document';
        blobs.remove(f['id']);
        if (target != null) _pendingAttach[f['id']! as String] = target;
        return (
          201,
          {
            'kind': 'upload',
            'file': _file(f),
            'upload': {
              'url': 'https://$uploadHost/u/${f['id']}',
              'chunkSize': 4,
            },
          },
        );
      case ('POST', ['files', final id, 'complete']):
        final f = file(id)!;
        if (body['providerFileId'] != 'p-$id' ||
            blobs[id]?.length != f['size']) {
          return error(422, 'upload_mismatch', 'Upload did not match.');
        }
        f['status'] = 'ready';
        if (_pendingAttach.remove(id) case final t?) {
          links.add((id, t.$1, t.$2));
        }
        return (200, _file(f));
      case ('POST', ['files', final id, 'cancel']):
        files.removeWhere((f) => f['id'] == id);
        return (204, null);
      case ('PATCH', ['files', final id]):
        final f = file(id)!..addAll(body);
        return (200, _file(f));
      case ('DELETE', ['files', 'attachments']):
        links.removeWhere(
          (l) =>
              l.$1 == body['fileId'] &&
              l.$2 == body['module'] &&
              l.$3 == body['recordId'],
        );
        return (204, null);
      case ('DELETE', ['files', final id]):
        final f = file(id)!;
        final linked = links.where((l) => l.$1 == id).length;
        if (linked > 0 && q['force'] != '1') {
          return error(409, 'file_linked', 'This file is attached.');
        }
        links.removeWhere((l) => l.$1 == id);
        f['deletedAt'] = '2026-12-09T09:00:00.000Z';
        return (204, null);
      case ('POST', ['files', final id, 'restore']):
        file(id)!['deletedAt'] = null;
        return (204, null);
      case ('DELETE', ['files', final id, 'permanent']):
        files.removeWhere((f) => f['id'] == id);
        return (204, null);
      case ('GET', ['files', 'attachments']):
        return (
          200,
          {
            'files': [
              for (final l in links)
                if (l.$2 == q['module'] && l.$3 == q['recordId'])
                  _file(file(l.$1)!),
            ],
          },
        );
      case ('POST', ['files', 'attachments']):
        links.add((
          body['fileId']! as String,
          body['module']! as String,
          body['recordId']! as String,
        ));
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
