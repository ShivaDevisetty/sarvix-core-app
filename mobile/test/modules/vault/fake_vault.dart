import 'package:http/http.dart' as http;

/// In-memory Vault and My IDs endpoints for widget tests. Like the real
/// server it only ever holds auth keys and envelopes, never secrets.
class FakeVault {
  Map<String, Object?>? vault;
  final items = <Map<String, Object?>>[];
  final docs = <Map<String, Object?>>[];
  final devices = <String, Map<String, Object?>>{};
  final events = <String>[];
  int reveals = 0;
  int failures = 0;

  static const now = '2026-12-09T10:00:00.000Z';

  Map<String, Object?> status() => {
    'exists': vault != null,
    'kdf': vault?['kdf'],
    'saltMaster': vault?['saltMaster'],
    'saltView': vault?['saltView'],
    'recoveryConfirmed': vault?['recoveryConfirmed'] ?? false,
    'settings': {
      'autoLockMinutes': 5,
      'clipboardSeconds': 30,
      'historyKeep': 5,
      'backupReminderDays': 30,
      'idWarningDays': 90,
    },
    'lastBackupAt': null,
    'lockedUntil': null,
  };

  (int, Object?) _error(int status, String code) => (
    status,
    {
      'error': {'code': code, 'message': code},
    },
  );

  bool _view(Map<String, Object?> body) =>
      body['authView'] != null && body['authView'] == vault?['authView'];

  (int, Object?)? handle(http.Request request, Map<String, Object?> body) {
    final seg = request.url.pathSegments.skip(2).toList();
    if (seg.isEmpty || (seg[0] != 'vault' && seg[0] != 'ids')) return null;

    Map<String, Object?>? find(List<Map<String, Object?>> list, String id) =>
        list.where((r) => r['id'] == id).firstOrNull;

    (int, Object?) update(
      List<Map<String, Object?>> list,
      String id,
      Map<String, Object?> patch,
    ) {
      final row = find(list, id);
      if (row == null) return _error(404, 'not_found');
      if (patch['version'] != row['version']) {
        return _error(409, 'version_conflict');
      }
      if (patch.containsKey('secretBlob') && !_view(patch)) {
        return _error(401, 'wrong_view_password');
      }
      for (final e in patch.entries) {
        if (e.key == 'version' || e.key == 'authView') continue;
        if (e.key == 'passwordChanged') continue;
        row[e.key] = e.value;
      }
      row['version'] = (row['version']! as int) + 1;
      return (200, _public(row));
    }

    switch ((request.method, seg)) {
      case ('GET', ['vault']):
        return (200, status());
      case ('POST', ['vault']):
        vault = {...body, 'recoveryConfirmed': false};
        return (201, status());
      case ('POST', ['vault', 'confirm-recovery']):
        vault!['recoveryConfirmed'] = true;
        return (204, null);
      case ('POST', ['vault', 'unlock']):
        if (body['authMaster'] != vault?['authMaster']) {
          failures++;
          return _error(401, 'wrong_master_password');
        }
        return (200, {'browseKeyByMaster': vault!['browseKeyByMaster']});
      case ('POST', ['vault', 'verify-view']):
        if (!_view(body)) return _error(401, 'wrong_view_password');
        return (200, {'secretKeyByView': vault!['secretKeyByView']});
      case ('GET', ['vault', 'recovery']):
        return (
          200,
          {
            'browseKeyByRecovery': vault!['browseKeyByRecovery'],
            'secretKeyByRecovery': vault!['secretKeyByRecovery'],
          },
        );
      case ('POST', ['vault', 'recovery']):
        if (body['authRecovery'] != vault?['authRecovery']) {
          return _error(401, 'wrong_recovery_key');
        }
        vault!.addAll(body..remove('authRecovery'));
        devices.clear();
        return (204, null);
      case ('PATCH', ['vault', 'settings']):
        return (200, {...status()['settings']! as Map, ...body});
      case ('POST', ['vault', 'events']):
        events.add(body['kind']! as String);
        return (204, null);

      case ('GET', ['vault', 'items']):
        return (200, {'items': items.map(_public).toList()});
      case ('POST', ['vault', 'items']):
        if (!_view(body)) return _error(401, 'wrong_view_password');
        final row = {
          ...body..remove('authView'),
          'collectionId': body['collectionId'],
          'favorite': body['favorite'] ?? false,
          'archived': false,
          'version': 1,
          'reviewAt': body['reviewAt'],
          'reviewEveryDays': body['reviewEveryDays'],
          'passwordChangedAt': null,
          'lastOpenedAt': null,
          'deletedAt': null,
          'createdAt': now,
          'updatedAt': now,
        };
        items.add(row);
        return (201, _public(row));
      case ('PATCH', ['vault', 'items', final id]):
        return update(items, id, body);
      case ('DELETE', ['vault', 'items', final id]):
        final row = find(items, id);
        if (row == null) return _error(404, 'not_found');
        if (row['deletedAt'] != null) {
          items.remove(row);
        } else {
          row['deletedAt'] = now;
        }
        return (204, null);
      case ('POST', ['vault', 'items', final id, 'restore']):
        final row = find(items, id)!..['deletedAt'] = null;
        return (200, _public(row));
      case ('POST', ['vault', 'items', final id, 'reveal']):
        if (!_view(body)) return _error(401, 'wrong_view_password');
        reveals++;
        return (
          200,
          {
            'secretKeyByView': vault!['secretKeyByView'],
            'secretBlob': find(items, id)!['secretBlob'],
          },
        );

      case ('POST', ['vault', 'devices']):
        if (body['authMaster'] != vault?['authMaster']) {
          return _error(401, 'wrong_master_password');
        }
        devices[body['id']! as String] = {...body, 'failures': 0};
        return (201, {'id': body['id'], 'kind': body['kind']});
      case ('POST', ['vault', 'devices', final id, 'unlock']):
        final d = devices[id];
        if (d == null) return _error(410, 'device_revoked');
        if (body['auth'] != d['auth']) {
          d['failures'] = (d['failures']! as int) + 1;
          if (d['failures'] == 5) devices.remove(id);
          return _error(
            401,
            d['failures'] == 5 ? 'device_revoked' : 'wrong_pin',
          );
        }
        return (200, {'wrappedKey': d['wrappedKey']});
      case ('DELETE', ['vault', 'devices', final id]):
        devices.remove(id);
        return (204, null);

      case ('GET', ['ids']):
        return (200, {'documents': docs.map(_public).toList()});
      case ('POST', ['ids']):
      case ('POST', ['ids', _, 'renew']):
        if (!_view(body)) return _error(401, 'wrong_view_password');
        final row = {
          ...body..remove('authView'),
          'issueDate': body['issueDate'],
          'expiryDate': body['expiryDate'],
          'lifetime': body['lifetime'] ?? false,
          'status': 'active',
          'replacesId': seg.length == 3 ? seg[1] : null,
          'relatedIds': body['relatedIds'] ?? const <String>[],
          'reminderDays': body['reminderDays'] ?? const [90, 30, 7],
          'version': 1,
          'deletedAt': null,
          'createdAt': now,
          'updatedAt': now,
        };
        if (seg.length == 3) {
          find(docs, seg[1])!['status'] = 'renewed';
        }
        docs.add(row);
        return (201, _public(row));
      case ('PATCH', ['ids', final id]):
        return update(docs, id, body);
      case ('DELETE', ['ids', final id]):
        find(docs, id)!['deletedAt'] = now;
        return (204, null);
      case ('POST', ['ids', final id, 'reveal']):
        if (!_view(body)) return _error(401, 'wrong_view_password');
        reveals++;
        return (
          200,
          {
            'secretKeyByView': vault!['secretKeyByView'],
            'secretBlob': find(docs, id)!['secretBlob'],
          },
        );
    }
    return null;
  }

  /// What list endpoints return: never the secret blob.
  static Map<String, Object?> _public(Map<String, Object?> row) =>
      Map.of(row)..remove('secretBlob');
}
