import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'local_store.dart';

/// Offline layer under [SarvixApi.call] (docs/adr/0006):
///
/// - Successful reads are saved, encrypted, on the device. Without a
///   connection the saved copy is returned instead.
/// - Writes made without a connection go to an outbox. Each has an operation
///   id (sent as Idempotency-Key, so a retry is never applied twice) and the
///   version of the record it was based on (sent as If-Match).
/// - The outbox is replayed in order when the connection returns. A change
///   the server rejects because the record moved on becomes a conflict for
///   the person to settle; nothing is overwritten silently.
/// - Saved data is refreshed per module when the server's change counter for
///   that module moves (GET /api/v1/sync).
class OfflineEngine {
  OfflineEngine(this.store, {DateTime Function()? now, Random? random})
    : _now = now ?? DateTime.now,
      _random = random ?? Random.secure();

  final LocalStore store;
  final DateTime Function() _now;
  final Random _random;

  final status = ValueNotifier(const OfflineStatus());

  // --- Paths and modules ---------------------------------------------------------

  static const _segmentModule = {
    'notes': 'notes',
    'tasks': 'todo',
    'events': 'calendar',
    'calendars': 'calendar',
    'files': 'files',
    'storage': 'files',
    'vault': 'vault',
    'ids': 'ids',
    'fitness': 'fitness',
    'health': 'fitness',
    'travel': 'travel',
    'journey': 'journey',
    'cashflow': 'cashflow',
    'wealth': 'wealth',
    'me': 'settings',
    'notifications': 'notifications',
    'membership': 'membership',
    'home': 'home',
    'search': 'search',
  };

  /// Modules whose screens combine data from every other module.
  static const _aggregate = {'home', 'search'};

  static String? moduleOf(String path) {
    final m = RegExp(r'^/api/v1/([^/?]+)').firstMatch(path);
    return m == null ? null : _segmentModule[m.group(1)];
  }

  static String _bare(String path) => path.split('?').first;

  /// Record ids always contain a digit; collection and action names never do.
  static final _id = RegExp(r'^(?=.*[0-9])[A-Za-z0-9_-]{2,64}$');

  /// The record id at the end of an item path such as /api/v1/notes/{id}.
  static String? itemIdOf(String path) {
    final parts = _bare(path).split('/');
    if (parts.length < 5) return null;
    final last = parts.last;
    return _id.hasMatch(last) ? last : null;
  }

  /// Reads that are worth keeping. Everything under /api/v1 except the sync
  /// endpoint itself.
  static bool cacheableGet(String path) =>
      path.startsWith('/api/v1/') &&
      !path.startsWith('/api/v1/sync') &&
      moduleOf(path) != null;

  static final _onlineOnly = RegExp(
    r'/(upload|uploads|connect|disconnect|reveal|reveal-all|unlock|verify-view|recovery|devices|export|parse-link|search|sync|complete-upload|confirm-recovery|afford|payoff|preview|run|reconcile|imports|snapshots|reminder)(/|$|\?)',
  );

  /// Writes that may wait in the outbox. Vault and My IDs changes that carry
  /// the view password's auth key are never stored, so they need a
  /// connection; so do uploads, sign-in steps and anything that asks an
  /// outside service.
  static bool queueable(String method, String path, Object? body) {
    if (method == 'GET' || method == 'HEAD') return false;
    final module = moduleOf(path);
    if (module == null || _aggregate.contains(module)) return false;
    if (_onlineOnly.hasMatch(_bare(path))) return false;
    if (path == '/api/v1/vault' || path.startsWith('/api/v1/vault/settings')) {
      return false;
    }
    if (body is Map && body.containsKey('authView')) return false;
    if (module == 'files' && method == 'POST') return false;
    if (module == 'settings' && !path.startsWith('/api/v1/me/settings')) {
      return false;
    }
    return true;
  }

  /// Vault answers kept so the Vault can be opened offline once the person
  /// turns that on. They are ciphertext that only the passwords can open.
  static final _vaultPost = RegExp(
    r'^/api/v1/(vault/unlock|vault/verify-view|vault/items/[A-Za-z0-9_-]+/reveal|ids/[A-Za-z0-9_-]+/reveal)$',
  );
  static bool vaultCacheable(String path) => _vaultPost.hasMatch(path);

  // --- Saved reads ---------------------------------------------------------------

  Future<Json?> cached(String path) async {
    final raw = await store.read('c:$path');
    if (raw == null) return null;
    return (jsonDecode(raw) as Json)['body'] as Json?;
  }

  Future<void> remember(String path, Json body) async {
    final module = moduleOf(path);
    if (module == null) return;
    await store.write(
      'c:$path',
      jsonEncode({
        'module': module,
        'at': _now().toUtc().toIso8601String(),
        'body': body,
      }),
    );
    await _index(body);
  }

  /// Saves every record (a map with id and updatedAt) found in a response,
  /// so its version is known when it is edited offline.
  Future<void> _index(Object? json) async {
    if (json is Map) {
      final id = json['id'];
      if (id is String && json['updatedAt'] is String) {
        await store.write('r:$id', jsonEncode(json));
      }
      for (final v in json.values) {
        await _index(v);
      }
    } else if (json is List) {
      for (final v in json) {
        await _index(v);
      }
    }
  }

  Future<Json?> record(String id) async {
    final raw = await store.read('r:$id');
    return raw == null ? null : jsonDecode(raw) as Json;
  }

  Future<List<String>> _cachedPaths({Set<String>? modules}) async {
    final keys = await store.keys('c:');
    final paths = <String>[];
    for (final k in keys) {
      final path = k.substring(2);
      final m = moduleOf(path);
      if (modules == null || modules.contains(m)) paths.add(path);
    }
    return paths;
  }

  // --- Outbox --------------------------------------------------------------------

  String newId() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    final body = List.generate(
      22,
      (_) => chars[_random.nextInt(chars.length)],
    ).join();
    return 'c$body${_random.nextInt(10)}${chars[_random.nextInt(26)]}';
  }

  Future<int> _nextSeq() async {
    final meta = await _meta();
    final seq = ((meta['seq'] as int?) ?? 0) + 1;
    await _saveMeta({...meta, 'seq': seq});
    return seq;
  }

  /// Builds the operation for a write. Creates get a device-made id so the
  /// record keeps it once it reaches the server.
  Future<PendingOp> prepare(String method, String path, Object? body) async {
    var payload = body;
    final module = moduleOf(path) ?? 'other';
    final itemId = itemIdOf(path);
    if (method == 'POST' &&
        itemId == null &&
        _createsRecord(path) &&
        body is Map &&
        body['id'] == null) {
      payload = {...body.cast<String, Object?>(), 'id': newId()};
    }
    final base = itemId == null ? null : await record(itemId);
    return PendingOp(
      opId: 'op_${newId()}',
      seq: 0,
      method: method,
      path: path,
      body: payload,
      module: module,
      // A version made on this device means nothing to the server; the
      // earlier change in the outbox carries the real base.
      baseVersion: base?['_local'] == true
          ? null
          : base?['updatedAt'] as String?,
      base: base,
      createdAt: _now().toUtc(),
    );
  }

  /// Collection paths that create a record from the body.
  static bool _createsRecord(String path) {
    final parts = _bare(path).split('/');
    // /api/v1/notes, /api/v1/tasks, /api/v1/events, /api/v1/{module}/{collection}
    if (parts.length == 4) {
      return const {'notes', 'tasks', 'events'}.contains(parts[3]);
    }
    if (parts.length == 5) {
      // Cashflow collections that take a client id (tags are keyed by name).
      if (parts[3] == 'cashflow') {
        return const {
          'accounts',
          'categories',
          'recipients',
          'transactions',
          'budgets',
          'funds',
          'pay-schedules',
          'bills',
          'debts',
          'reports',
        }.contains(parts[4]);
      }
      if (parts[3] == 'wealth') {
        return const {'assets', 'liabilities', 'goals'}.contains(parts[4]);
      }
      return const {'fitness', 'travel', 'journey'}.contains(parts[3]) &&
          !const {
            'overview',
            'insights',
            'reports',
            'profile',
            'plan',
            'today',
            'activity',
          }.contains(parts[4]);
    }
    return false;
  }

  Future<List<PendingOp>> pending() async {
    final keys = (await store.keys('o:'))..sort();
    final ops = <PendingOp>[];
    for (final k in keys) {
      final raw = await store.read(k);
      if (raw != null) ops.add(PendingOp.fromJson(jsonDecode(raw) as Json));
    }
    return ops;
  }

  Future<bool> get hasPending async => (await store.keys('o:')).isNotEmpty;

  Future<PendingOp> enqueue(PendingOp op) async {
    final queued = op.copyWith(seq: await _nextSeq());
    await store.write(queued.key, jsonEncode(queued.toJson()));
    await _publish();
    return queued;
  }

  Future<void> _drop(PendingOp op) => store.delete(op.key);

  /// The result the app sees for a write that waits in the outbox, with the
  /// saved lists changed to match.
  Future<Json> applyLocally(PendingOp op) async {
    final now = _now().toUtc().toIso8601String();
    final body = (op.body is Map)
        ? (op.body! as Map).cast<String, Object?>()
        : <String, Object?>{};
    final itemId = itemIdOf(op.path);
    if (op.method == 'DELETE' && itemId != null) {
      await _removeEverywhere(op.module, itemId);
      return const {};
    }
    if ((op.method == 'PATCH' || op.method == 'PUT') && itemId != null) {
      final current = await record(itemId) ?? {'id': itemId};
      final merged = {
        ...current,
        ..._normalise(op.module, body, now),
        'updatedAt': now,
        '_local': true,
      };
      await store.write('r:$itemId', jsonEncode(merged));
      await _replaceEverywhere(op.module, merged);
      return merged;
    }
    if (op.method == 'POST' && body['id'] is String && itemId == null) {
      final created = {
        ..._defaults(op.module),
        ..._normalise(op.module, body, now),
        'createdAt': now,
        'updatedAt': now,
        '_local': true,
      };
      await store.write('r:${body['id']}', jsonEncode(created));
      await _insertEverywhere(op.path, created);
      return created;
    }
    // Other actions (restore, complete, mark read): the known record, if any.
    final parentId = _actionTarget(op.path);
    return parentId == null ? const {} : (await record(parentId)) ?? const {};
  }

  /// The record id in an action path such as /api/v1/notes/{id}/restore.
  static String? _actionTarget(String path) {
    final parts = _bare(path).split('/');
    for (final p in parts.reversed.skip(1)) {
      if (_id.hasMatch(p)) return p;
    }
    return null;
  }

  static Json _normalise(String module, Json body, String now) {
    final out = {...body}..remove('authView');
    if (module == 'todo' && out.containsKey('completed')) {
      out['completedAt'] = out.remove('completed') == true ? now : null;
    }
    return out;
  }

  static Json _defaults(String module) => switch (module) {
    'notes' => {
      'title': '',
      'body': '',
      'checklist': <Object?>[],
      'color': 'default',
      'tags': <Object?>[],
      'pinned': false,
      'archived': false,
      'remindAt': null,
      'deletedAt': null,
    },
    'todo' => {
      'parentId': null,
      'notes': '',
      'priority': 'none',
      'tags': <Object?>[],
      'startDate': null,
      'dueDate': null,
      'dueTime': null,
      'inMyDay': false,
      'remindAt': null,
      'recurrence': null,
      'completedAt': null,
      'deletedAt': null,
      'subtasks': <Object?>[],
      'overdue': false,
    },
    _ => const {},
  };

  /// Called after a write reached the server: keeps the saved copies in step.
  Future<void> confirmed(PendingOp op, Json response) async {
    final itemId = itemIdOf(op.path);
    if (op.method == 'DELETE' && itemId != null) {
      await _removeEverywhere(op.module, itemId);
      await store.delete('r:$itemId');
      return;
    }
    if (response['id'] is String && response['updatedAt'] is String) {
      final existed = await record(response['id']! as String) != null;
      await store.write('r:${response['id']}', jsonEncode(response));
      if (existed) {
        await _replaceEverywhere(op.module, response);
      } else if (op.method == 'POST' && itemId == null) {
        await _insertEverywhere(op.path, response);
      }
    }
  }

  Future<void> _rewrite(
    Set<String> modules,
    Object? Function(Object? json) change, {
    bool Function(String path)? only,
  }) async {
    for (final path in await _cachedPaths(modules: modules)) {
      if (only != null && !only(path)) continue;
      final raw = await store.read('c:$path');
      if (raw == null) continue;
      final entry = jsonDecode(raw) as Json;
      final before = jsonEncode(entry['body']);
      final after = change(entry['body']);
      if (jsonEncode(after) != before) {
        await store.write('c:$path', jsonEncode({...entry, 'body': after}));
      }
    }
  }

  Set<String> _withAggregates(String module) => {module, ..._aggregate};

  Future<void> _replaceEverywhere(String module, Json record) =>
      _rewrite(_withAggregates(module), (j) => _replace(j, record));

  Future<void> _removeEverywhere(String module, String id) =>
      _rewrite(_withAggregates(module), (j) => _remove(j, id));

  Future<void> _insertEverywhere(String collectionPath, Json record) {
    final module = moduleOf(collectionPath) ?? '';
    final bare = _bare(collectionPath);
    return _rewrite(
      {module},
      (j) => _insert(j, record),
      only: (p) => _bare(p) == bare && _fitsView(module, p, record),
    );
  }

  /// Which saved views of a list a new record belongs in.
  static bool _fitsView(String module, String path, Json r) {
    final view = Uri.parse(path).queryParameters['view'];
    if (view == null) return true;
    return switch (module) {
      'notes' => view == 'active',
      'todo' => switch (view) {
        'all' => true,
        'inbox' => r['dueDate'] == null,
        'myday' => r['inMyDay'] == true,
        _ => false,
      },
      _ => !const {'deleted', 'archived', 'completed'}.contains(view),
    };
  }

  static Object? _replace(Object? json, Json record) {
    if (json is Map) {
      if (json['id'] == record['id']) return {...json, ...record};
      return json.map((k, v) => MapEntry(k, _replace(v, record)));
    }
    if (json is List) return json.map((v) => _replace(v, record)).toList();
    return json;
  }

  static Object? _remove(Object? json, String id) {
    if (json is Map) return json.map((k, v) => MapEntry(k, _remove(v, id)));
    if (json is List) {
      return json
          .where((v) => !(v is Map && v['id'] == id))
          .map((v) => _remove(v, id))
          .toList();
    }
    return json;
  }

  /// Puts a new record at the start of the response's main list.
  static Object? _insert(Object? json, Json record) {
    if (json is! Map) return json;
    for (final e in json.entries) {
      final v = e.value;
      if (v is List &&
          (v.isEmpty || v.first is Map && (v.first as Map).containsKey('id'))) {
        if (v.any((x) => x is Map && x['id'] == record['id'])) return json;
        return {
          ...json,
          e.key: [record, ...v],
        };
      }
    }
    return json;
  }

  // --- Replay --------------------------------------------------------------------

  Future<SyncReport>? _running;

  /// Sends the outbox in order, then refreshes the modules that changed.
  Future<SyncReport> sync(Sender send) =>
      _running ??= _sync(send).whenComplete(() => _running = null);

  Future<SyncReport> _sync(Sender send) async {
    status.value = status.value.copyWith(syncing: true);
    final report = SyncReport();
    try {
      await _replay(send, report);
      if (!report.offline && !report.signedOut) await _refresh(send, report);
      if (!report.offline && !report.signedOut) {
        final meta = await _meta();
        await _saveMeta({
          ...meta,
          'lastSync': _now().toUtc().toIso8601String(),
        });
      }
    } finally {
      await _publish(online: !report.offline, syncing: false);
    }
    return report;
  }

  Future<void> _replay(Sender send, SyncReport report) async {
    for (final op in await pending()) {
      final http.Response res;
      try {
        res = await send(
          op.method,
          op.path,
          body: op.body,
          headers: op.headers,
        );
      } on Object catch (e) {
        if (isNetworkError(e)) {
          report.offline = true;
          return;
        }
        rethrow;
      }
      final outcome = await _settle(send, op, res, report);
      if (outcome == _Outcome.stop) return;
    }
  }

  Future<_Outcome> _settle(
    Sender send,
    PendingOp op,
    http.Response res,
    SyncReport report,
  ) async {
    final body = _decode(res.body);
    final code = (body['error'] is Map)
        ? (body['error']! as Map)['code'] as String?
        : null;
    final s = res.statusCode;
    if (s >= 200 && s < 300) {
      await _drop(op);
      await confirmed(op, body);
      report.applied++;
      report.modules.add(op.module);
      return _Outcome.next;
    }
    if (s == 401) {
      report.signedOut = true;
      return _Outcome.stop;
    }
    if (s >= 500 || s == 429 || (s == 409 && code == 'in_progress')) {
      report.offline = s >= 500;
      return _Outcome.stop;
    }
    if (s == 409 && code == 'duplicate' && op.method == 'POST') {
      await _drop(op); // made by an earlier try that lost its answer
      report.modules.add(op.module);
      return _Outcome.next;
    }
    if (s == 404 && op.method == 'DELETE') {
      await _drop(op); // already gone
      return _Outcome.next;
    }
    if (s == 409 && (code == 'conflict' || code == 'version_conflict')) {
      final theirs = await _fetchTheirs(send, op);
      if (theirs != null && await _autoMerge(send, op, theirs, report)) {
        return _Outcome.next;
      }
      await _conflict(op, ConflictKind.changed, theirs, _message(body));
      report.conflicts++;
      return _Outcome.next;
    }
    await _conflict(
      op,
      s == 404 ? ConflictKind.deletedElsewhere : ConflictKind.rejected,
      null,
      _message(body),
    );
    report.conflicts++;
    return _Outcome.next;
  }

  static String _message(Json body) =>
      ((body['error'] is Map)
          ? (body['error']! as Map)['message'] as String?
          : null) ??
      'The server did not accept this change';

  static Json _decode(String text) {
    if (text.isEmpty) return const {};
    try {
      final d = jsonDecode(text);
      return d is Map<String, Object?> ? d : const {};
    } on FormatException {
      return const {};
    }
  }

  Future<Json?> _fetchTheirs(Sender send, PendingOp op) async {
    final id = itemIdOf(op.path) ?? _actionTarget(op.path);
    if (id == null) return null;
    final itemPath = _bare(op.path)
        .substring(0, _bare(op.path).indexOf(id) + id.length);
    try {
      final res = await send('GET', itemPath);
      if (res.statusCode != 200) return null;
      final theirs = _decode(res.body);
      await store.write('r:$id', jsonEncode(theirs));
      return theirs;
    } on Object {
      return null;
    }
  }

  static const _serverFields = {
    'id',
    'createdAt',
    'updatedAt',
    'version',
    'deletedAt',
  };

  /// Modules where two edits to different fields of one record can both be kept.
  static bool _mergeable(String module, Json body) => switch (module) {
    'todo' ||
    'calendar' ||
    'journey' ||
    'fitness' ||
    'settings' ||
    'notifications' => true,
    // A note's text is never merged automatically.
    'notes' => !body.containsKey('body') && !body.containsKey('checklist'),
    // Money and secrets: always the person's choice.
    _ => false,
  };

  Future<bool> _autoMerge(
    Sender send,
    PendingOp op,
    Json theirs,
    SyncReport report,
  ) async {
    final base = op.base;
    final body = op.body;
    if (base == null || body is! Map || op.method == 'DELETE') return false;
    if (!_mergeable(op.module, body.cast<String, Object?>())) return false;
    final changedThere = {
      for (final k in {...base.keys, ...theirs.keys})
        if (!_serverFields.contains(k) &&
            !k.startsWith('_') &&
            jsonEncode(base[k]) != jsonEncode(theirs[k]))
          k,
    };
    if (body.keys.any(changedThere.contains)) return false;
    final retry = op.rebased(theirs);
    try {
      final res = await send(
        retry.method,
        retry.path,
        body: retry.body,
        headers: retry.headers,
      );
      if (res.statusCode >= 200 && res.statusCode < 300) {
        await _drop(op);
        await confirmed(op, _decode(res.body));
        report.applied++;
        report.merged++;
        report.modules.add(op.module);
        return true;
      }
    } on Object {
      return false;
    }
    return false;
  }

  // --- Conflicts -----------------------------------------------------------------

  Future<void> _conflict(
    PendingOp op,
    ConflictKind kind,
    Json? theirs,
    String message,
  ) async {
    await _drop(op);
    final c = SyncConflict(
      id: op.opId,
      op: op,
      kind: kind,
      theirs: theirs,
      message: message,
      at: _now().toUtc(),
    );
    await store.write('x:${c.id}', jsonEncode(c.toJson()));
  }

  Future<List<SyncConflict>> conflicts() async {
    final out = <SyncConflict>[];
    for (final k in (await store.keys('x:'))..sort()) {
      final raw = await store.read(k);
      if (raw != null) out.add(SyncConflict.fromJson(jsonDecode(raw) as Json));
    }
    out.sort((a, b) => a.at.compareTo(b.at));
    return out;
  }

  /// Settles a conflict. Keeping this device's version resends it on top of
  /// the server's; keeping both adds this device's version as a new record.
  Future<void> resolve(
    SyncConflict c,
    ConflictChoice choice,
    Sender send,
  ) async {
    switch (choice) {
      case ConflictChoice.keepTheirs:
        if (c.theirs != null) await _replaceEverywhere(c.op.module, c.theirs!);
      case ConflictChoice.keepMine:
        final op = c.theirs == null
            ? c.op.copyWith(opId: 'op_${newId()}', clearBase: true)
            : c.op.rebased(c.theirs!).copyWith(opId: 'op_${newId()}');
        // A record deleted on the server comes back as a new one.
        final resend =
            c.kind == ConflictKind.deletedElsewhere && c.op.method != 'DELETE'
            ? await _recreate(c)
            : op;
        if (resend != null) await enqueue(resend);
      case ConflictChoice.keepBoth:
        final copy = await _copyOf(c);
        if (copy != null) await enqueue(copy);
        if (c.theirs != null) await _replaceEverywhere(c.op.module, c.theirs!);
    }
    await store.delete('x:${c.id}');
    await _publish();
    unawaited(sync(send));
  }

  static const _copyFields = {
    'notes': ['title', 'body', 'checklist', 'color', 'tags', 'pinned'],
    'todo': [
      'title',
      'notes',
      'priority',
      'tags',
      'dueDate',
      'dueTime',
      'inMyDay',
    ],
  };

  static bool canKeepBoth(SyncConflict c) =>
      _copyFields.containsKey(c.op.module) && c.op.method != 'DELETE';

  Future<PendingOp?> _copyOf(SyncConflict c) async {
    final fields = _copyFields[c.op.module];
    if (fields == null) return null;
    final mine = {
      ...?c.op.base,
      ...?(c.op.body as Map?)?.cast<String, Object?>(),
    };
    final body = {
      for (final f in fields)
        if (mine.containsKey(f)) f: mine[f],
    };
    body['title'] = '${body['title'] ?? ''} (copy)'.trim();
    final collection = '/api/v1/${c.op.module == 'todo' ? 'tasks' : 'notes'}';
    final op = await prepare('POST', collection, body);
    await applyLocally(op);
    return op;
  }

  Future<PendingOp?> _recreate(SyncConflict c) async {
    final itemId = itemIdOf(c.op.path);
    if (itemId == null) return null;
    final collection = _bare(c.op.path)
        .substring(0, _bare(c.op.path).lastIndexOf('/'));
    if (!_createsRecord(collection)) return null;
    final fields = _copyFields[c.op.module];
    final mine = {
      ...?c.op.base,
      ...?(c.op.body as Map?)?.cast<String, Object?>(),
    };
    final body = fields == null
        ? {
            for (final e in mine.entries)
              if (!_serverFields.contains(e.key)) e.key: e.value,
          }
        : {
            for (final f in fields)
              if (mine.containsKey(f)) f: mine[f],
          };
    return prepare('POST', collection, body);
  }

  // --- Refresh -------------------------------------------------------------------

  Future<void> _refresh(Sender send, SyncReport report) async {
    final http.Response res;
    try {
      res = await send('GET', '/api/v1/sync');
    } on Object catch (e) {
      if (isNetworkError(e)) report.offline = true;
      return;
    }
    if (res.statusCode == 401) {
      report.signedOut = true;
      return;
    }
    if (res.statusCode != 200) return;
    final counters = ((_decode(res.body)['counters'] as Map?) ?? const {})
        .cast<String, Object?>();
    final meta = await _meta();
    final before = ((meta['counters'] as Map?) ?? const {})
        .cast<String, Object?>();
    final changed = <String>{
      for (final e in counters.entries)
        if (before[e.key] != e.value) e.key,
      ...report.modules,
    };
    if (!meta.containsKey('counters')) changed.addAll(_segmentModule.values);
    if (changed.isNotEmpty) changed.addAll(_aggregate);
    for (final path in await _cachedPaths(modules: changed)) {
      try {
        final r = await send('GET', path);
        if (r.statusCode == 200) {
          await remember(path, _decode(r.body));
          report.refreshed++;
        } else if (r.statusCode == 404) {
          await store.delete('c:$path');
        }
      } on Object catch (e) {
        if (isNetworkError(e)) {
          report.offline = true;
          return;
        }
      }
    }
    await _saveMeta({...await _meta(), 'counters': counters});
  }

  /// Fetches and saves [paths] so they are there offline before they are opened.
  Future<int> prewarm(Sender send, Iterable<String> paths) async {
    var saved = 0;
    for (final path in paths) {
      try {
        final r = await send('GET', path);
        if (r.statusCode == 200) {
          await remember(path, _decode(r.body));
          saved++;
        }
      } on Object catch (e) {
        if (isNetworkError(e)) break;
      }
    }
    await _publish();
    return saved;
  }

  // --- Vault offline -------------------------------------------------------------

  Future<bool> get vaultOffline async =>
      (await _meta())['vaultOffline'] == true;

  /// Turning it off removes the saved Vault answers straight away.
  Future<void> setVaultOffline(bool on) async {
    await _saveMeta({...await _meta(), 'vaultOffline': on});
    if (!on) {
      for (final k in await store.keys('p:')) {
        await store.delete(k);
      }
    }
    await _publish();
  }

  Future<void> rememberPost(String path, Json body) =>
      store.write('p:$path', jsonEncode(body));

  Future<Json?> cachedPost(String path) async {
    final raw = await store.read('p:$path');
    return raw == null ? null : jsonDecode(raw) as Json;
  }

  /// Failed offline unlock attempts, so a lost phone can't be tried forever.
  Future<int> failedUnlocks() async =>
      ((await _meta())['failedUnlocks'] as int?) ?? 0;
  Future<void> setFailedUnlocks(int n) async =>
      _saveMeta({...await _meta(), 'failedUnlocks': n});

  /// When the app last fetched its offline bundle.
  Future<DateTime?> prewarmedAt() async {
    final raw = (await _meta())['prewarmedAt'] as String?;
    return raw == null ? null : DateTime.parse(raw);
  }

  Future<void> markPrewarmed() async => _saveMeta({
    ...await _meta(),
    'prewarmedAt': _now().toUtc().toIso8601String(),
  });

  // --- Status --------------------------------------------------------------------

  Future<Json> _meta() async {
    final raw = await store.read('meta');
    return raw == null ? <String, Object?>{} : jsonDecode(raw) as Json;
  }

  Future<void> _saveMeta(Json meta) => store.write('meta', jsonEncode(meta));

  Future<DateTime?> lastSync() async {
    final raw = (await _meta())['lastSync'] as String?;
    return raw == null ? null : DateTime.parse(raw).toLocal();
  }

  void markOnline(bool online) {
    if (status.value.online != online) {
      status.value = status.value.copyWith(online: online);
    }
  }

  Future<void> _publish({bool? online, bool? syncing}) async {
    status.value = status.value.copyWith(
      online: online,
      syncing: syncing,
      pending: (await store.keys('o:')).length,
      conflicts: (await store.keys('x:')).length,
      lastSync: await lastSync(),
      vaultOffline: await vaultOffline,
    );
  }

  Future<void> refreshStatus() => _publish();

  /// Number of saved responses per module.
  Future<Map<String, int>> savedByModule() async {
    final out = <String, int>{};
    for (final p in await _cachedPaths()) {
      final m = moduleOf(p);
      if (m != null) out[m] = (out[m] ?? 0) + 1;
    }
    return out;
  }

  /// Removes saved data. Pending changes are kept unless [everything] is set
  /// (sign-out), so clearing space never loses edits.
  Future<void> clear({bool everything = false}) async {
    if (everything) {
      await store.clear();
      status.value = const OfflineStatus();
      return;
    }
    for (final prefix in ['c:', 'r:', 'p:']) {
      for (final k in await store.keys(prefix)) {
        await store.delete(k);
      }
    }
    final meta = await _meta();
    await _saveMeta({...meta}..remove('counters'));
    await _publish();
  }

  static bool isNetworkError(Object e) {
    final name = e.runtimeType.toString();
    return e is http.ClientException ||
        e is TimeoutException ||
        name.contains('SocketException') ||
        name.contains('HandshakeException') ||
        name.contains('HttpException');
  }
}

typedef Json = Map<String, Object?>;

typedef Sender = Future<http.Response> Function(
  String method,
  String path, {
  Object? body,
  Map<String, String> headers,
});

enum _Outcome { next, stop }

class PendingOp {
  const PendingOp({
    required this.opId,
    required this.seq,
    required this.method,
    required this.path,
    required this.body,
    required this.module,
    required this.createdAt,
    this.baseVersion,
    this.base,
  });

  final String opId;
  final int seq;
  final String method;
  final String path;
  final Object? body;
  final String module;
  final String? baseVersion;

  /// The record as this device knew it when the change was made.
  final Json? base;
  final DateTime createdAt;

  String get key => 'o:${seq.toString().padLeft(10, '0')}';

  Map<String, String> get headers => {
    'idempotency-key': opId,
    if (baseVersion != null && method != 'POST') 'if-match': baseVersion!,
  };

  /// The same change on top of the server's current record.
  PendingOp rebased(Json theirs) {
    var body = this.body;
    if (body is Map &&
        body.containsKey('version') &&
        theirs['version'] != null) {
      body = {...body.cast<String, Object?>(), 'version': theirs['version']};
    }
    return copyWith(
      opId: '${opId}_r${theirs['updatedAt'].hashCode.abs() % 100000}',
      body: body,
      baseVersion: theirs['updatedAt'] as String?,
      base: theirs,
    );
  }

  PendingOp copyWith({
    String? opId,
    int? seq,
    Object? body,
    String? baseVersion,
    Json? base,
    bool clearBase = false,
  }) => PendingOp(
    opId: opId ?? this.opId,
    seq: seq ?? this.seq,
    method: method,
    path: path,
    body: body ?? this.body,
    module: module,
    createdAt: createdAt,
    baseVersion: clearBase ? null : baseVersion ?? this.baseVersion,
    base: clearBase ? null : base ?? this.base,
  );

  Json toJson() => {
    'opId': opId,
    'seq': seq,
    'method': method,
    'path': path,
    'body': body,
    'module': module,
    'baseVersion': baseVersion,
    'base': base,
    'createdAt': createdAt.toIso8601String(),
  };

  factory PendingOp.fromJson(Json j) => PendingOp(
    opId: j['opId']! as String,
    seq: j['seq']! as int,
    method: j['method']! as String,
    path: j['path']! as String,
    body: j['body'],
    module: j['module']! as String,
    baseVersion: j['baseVersion'] as String?,
    base: (j['base'] as Map?)?.cast<String, Object?>(),
    createdAt: DateTime.parse(j['createdAt']! as String),
  );

  /// Short description for the Sync screen.
  String get describe {
    final what = switch (method) {
      'POST' =>
        OfflineEngine.itemIdOf(path) == null &&
                (body is Map && (body! as Map).containsKey('id'))
            ? 'New'
            : 'Update',
      'DELETE' => 'Delete',
      _ => 'Edit',
    };
    final title =
        (body is Map
            ? (body! as Map)['title'] ?? (body! as Map)['name']
            : null) ??
        base?['title'] ??
        base?['name'];
    return title == null ? '$what in ${moduleLabel(module)}' : '$what: $title';
  }
}

String moduleLabel(String module) =>
    const {
      'notes': 'Notes',
      'todo': 'To-Do',
      'calendar': 'Calendar',
      'files': 'My Files',
      'vault': 'Vault',
      'ids': 'My IDs',
      'fitness': 'Fitness',
      'travel': 'Travel',
      'journey': 'My Journey',
      'cashflow': 'Cashflow',
      'wealth': 'Wealth',
      'settings': 'Settings',
      'notifications': 'Reminders',
      'membership': 'Membership',
      'home': 'Home',
      'search': 'Search',
    }[module] ??
    module;

enum ConflictKind { changed, deletedElsewhere, rejected }

enum ConflictChoice { keepMine, keepTheirs, keepBoth }

class SyncConflict {
  const SyncConflict({
    required this.id,
    required this.op,
    required this.kind,
    required this.theirs,
    required this.message,
    required this.at,
  });

  final String id;
  final PendingOp op;
  final ConflictKind kind;
  final Json? theirs;
  final String message;
  final DateTime at;

  Json toJson() => {
    'id': id,
    'op': op.toJson(),
    'kind': kind.name,
    'theirs': theirs,
    'message': message,
    'at': at.toIso8601String(),
  };

  factory SyncConflict.fromJson(Json j) => SyncConflict(
    id: j['id']! as String,
    op: PendingOp.fromJson((j['op']! as Map).cast<String, Object?>()),
    kind: ConflictKind.values.byName(j['kind']! as String),
    theirs: (j['theirs'] as Map?)?.cast<String, Object?>(),
    message: j['message']! as String,
    at: DateTime.parse(j['at']! as String),
  );
}

class SyncReport {
  int applied = 0;
  int merged = 0;
  int conflicts = 0;
  int refreshed = 0;
  bool offline = false;
  bool signedOut = false;
  final modules = <String>{};
}

@immutable
class OfflineStatus {
  const OfflineStatus({
    this.online = true,
    this.syncing = false,
    this.pending = 0,
    this.conflicts = 0,
    this.lastSync,
    this.vaultOffline = false,
  });

  final bool online;
  final bool syncing;
  final int pending;
  final int conflicts;
  final DateTime? lastSync;
  final bool vaultOffline;

  OfflineStatus copyWith({
    bool? online,
    bool? syncing,
    int? pending,
    int? conflicts,
    DateTime? lastSync,
    bool? vaultOffline,
  }) => OfflineStatus(
    online: online ?? this.online,
    syncing: syncing ?? this.syncing,
    pending: pending ?? this.pending,
    conflicts: conflicts ?? this.conflicts,
    lastSync: lastSync ?? this.lastSync,
    vaultOffline: vaultOffline ?? this.vaultOffline,
  );
}
