import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api_client.dart';

// Models and calls for the Vault and My IDs (contract/openapi.json,
// docs/adr/0014). Everything secret arrives as encrypted envelopes; the
// session in modules/vault/session.dart decrypts them on the device.

typedef Json = Map<String, Object?>;

List<T> _list<T>(Object? raw, T Function(Json) parse) =>
    ((raw as List<Object?>?) ?? const [])
        .map((e) => parse(e! as Json))
        .toList();

DateTime? _instant(Object? raw) =>
    raw == null ? null : DateTime.parse(raw as String).toLocal();

class VaultSettings {
  const VaultSettings({
    this.autoLockMinutes = 5,
    this.clipboardSeconds = 30,
    this.historyKeep = 5,
    this.backupReminderDays = 30,
    this.idWarningDays = 90,
  });
  final int autoLockMinutes;
  final int clipboardSeconds;
  final int historyKeep;
  final int backupReminderDays;
  final int idWarningDays;

  factory VaultSettings.fromJson(Json j) => VaultSettings(
    autoLockMinutes: (j['autoLockMinutes'] as num?)?.toInt() ?? 5,
    clipboardSeconds: (j['clipboardSeconds'] as num?)?.toInt() ?? 30,
    historyKeep: (j['historyKeep'] as num?)?.toInt() ?? 5,
    backupReminderDays: (j['backupReminderDays'] as num?)?.toInt() ?? 30,
    idWarningDays: (j['idWarningDays'] as num?)?.toInt() ?? 90,
  );
}

class VaultStatus {
  const VaultStatus({
    required this.exists,
    required this.kdf,
    required this.saltMaster,
    required this.saltView,
    required this.recoveryConfirmed,
    required this.settings,
    required this.lastBackupAt,
    required this.lockedUntil,
  });
  final bool exists;
  final Json? kdf;
  final String? saltMaster;
  final String? saltView;
  final bool recoveryConfirmed;
  final VaultSettings settings;
  final DateTime? lastBackupAt;
  final DateTime? lockedUntil;

  factory VaultStatus.fromJson(Json j) => VaultStatus(
    exists: j['exists']! as bool,
    kdf: j['kdf'] as Json?,
    saltMaster: j['saltMaster'] as String?,
    saltView: j['saltView'] as String?,
    recoveryConfirmed: j['recoveryConfirmed'] as bool? ?? false,
    settings: VaultSettings.fromJson((j['settings'] as Json?) ?? const {}),
    lastBackupAt: _instant(j['lastBackupAt']),
    lockedUntil: _instant(j['lockedUntil']),
  );
}

class VaultItem {
  const VaultItem({
    required this.id,
    required this.category,
    required this.collectionId,
    required this.favorite,
    required this.archived,
    required this.browseBlob,
    required this.version,
    required this.reviewAt,
    required this.reviewEveryDays,
    required this.passwordChangedAt,
    required this.deletedAt,
    required this.updatedAt,
  });
  final String id;
  final String category;
  final String? collectionId;
  final bool favorite;
  final bool archived;
  final String browseBlob;
  final int version;
  final String? reviewAt;
  final int? reviewEveryDays;
  final DateTime? passwordChangedAt;
  final DateTime? deletedAt;
  final DateTime updatedAt;

  factory VaultItem.fromJson(Json j) => VaultItem(
    id: j['id']! as String,
    category: j['category']! as String,
    collectionId: j['collectionId'] as String?,
    favorite: j['favorite'] as bool? ?? false,
    archived: j['archived'] as bool? ?? false,
    browseBlob: j['browseBlob']! as String,
    version: (j['version']! as num).toInt(),
    reviewAt: j['reviewAt'] as String?,
    reviewEveryDays: (j['reviewEveryDays'] as num?)?.toInt(),
    passwordChangedAt: _instant(j['passwordChangedAt']),
    deletedAt: _instant(j['deletedAt']),
    updatedAt: _instant(j['updatedAt']) ?? DateTime.now(),
  );
}

class IdDocument {
  const IdDocument({
    required this.id,
    required this.type,
    required this.country,
    required this.label,
    required this.issueDate,
    required this.expiryDate,
    required this.lifetime,
    required this.status,
    required this.replacesId,
    required this.reminderDays,
    required this.browseBlob,
    required this.version,
    required this.deletedAt,
  });
  final String id;
  final String type;
  final String country;
  final String label;
  final String? issueDate;
  final String? expiryDate;
  final bool lifetime;
  final String status;
  final String? replacesId;
  final List<int> reminderDays;
  final String browseBlob;
  final int version;
  final DateTime? deletedAt;

  factory IdDocument.fromJson(Json j) => IdDocument(
    id: j['id']! as String,
    type: j['type']! as String,
    country: j['country']! as String,
    label: j['label']! as String,
    issueDate: j['issueDate'] as String?,
    expiryDate: j['expiryDate'] as String?,
    lifetime: j['lifetime'] as bool? ?? false,
    status: j['status'] as String? ?? 'active',
    replacesId: j['replacesId'] as String?,
    reminderDays: [
      for (final d in (j['reminderDays'] as List<Object?>? ?? const []))
        (d! as num).toInt(),
    ],
    browseBlob: j['browseBlob']! as String,
    version: (j['version']! as num).toInt(),
    deletedAt: _instant(j['deletedAt']),
  );
}

class VaultDevice {
  const VaultDevice({
    required this.id,
    required this.kind,
    required this.label,
    required this.lastUsedAt,
  });
  final String id;
  final String kind;
  final String label;
  final DateTime? lastUsedAt;

  factory VaultDevice.fromJson(Json j) => VaultDevice(
    id: j['id']! as String,
    kind: j['kind']! as String,
    label: j['label']! as String,
    lastUsedAt: _instant(j['lastUsedAt']),
  );
}

/// A record's secret blob with the view-wrapped secret key that opens it.
typedef Revealed = ({String secretKeyByView, String secretBlob});

class VaultApi {
  VaultApi(this._api);
  final SarvixApi _api;

  SarvixApi get client => _api;

  Future<VaultStatus> status() async =>
      VaultStatus.fromJson(await _api.call('GET', '/api/v1/vault'));
  Future<VaultStatus> setup(Json body) async => VaultStatus.fromJson(
    await _api.call('POST', '/api/v1/vault', body: body),
  );
  Future<void> confirmRecovery() =>
      _api.call('POST', '/api/v1/vault/confirm-recovery');
  Future<String> unlock(String authMaster) async =>
      (await _api.call(
            'POST',
            '/api/v1/vault/unlock',
            body: {'authMaster': authMaster},
          ))['browseKeyByMaster']!
          as String;
  Future<String> verifyView(String authView) async =>
      (await _api.call(
            'POST',
            '/api/v1/vault/verify-view',
            body: {'authView': authView},
          ))['secretKeyByView']!
          as String;
  Future<Json> recoveryWraps() => _api.call('GET', '/api/v1/vault/recovery');
  Future<void> recover(Json body) =>
      _api.call('POST', '/api/v1/vault/recovery', body: body);
  Future<VaultSettings> updateSettings(Json patch) async =>
      VaultSettings.fromJson(
        await _api.call('PATCH', '/api/v1/vault/settings', body: patch),
      );
  Future<void> recordEvent(String kind, {String? recordId, String? detail}) =>
      _api.call(
        'POST',
        '/api/v1/vault/events',
        body: {'kind': kind, 'recordId': ?recordId, 'detail': ?detail},
      );

  // --- items ---
  Future<List<VaultItem>> items() async => _list(
    (await _api.call('GET', '/api/v1/vault/items'))['items'],
    VaultItem.fromJson,
  );
  Future<VaultItem> createItem(Json body) async => VaultItem.fromJson(
    await _api.call('POST', '/api/v1/vault/items', body: body),
  );
  Future<VaultItem> updateItem(String id, Json body) async =>
      VaultItem.fromJson(
        await _api.call('PATCH', '/api/v1/vault/items/$id', body: body),
      );
  Future<void> deleteItem(String id) =>
      _api.call('DELETE', '/api/v1/vault/items/$id');
  Future<VaultItem> restoreItem(String id) async => VaultItem.fromJson(
    await _api.call('POST', '/api/v1/vault/items/$id/restore'),
  );
  Future<VaultItem> markReviewed(String id, String today) async =>
      VaultItem.fromJson(
        await _api.call(
          'POST',
          '/api/v1/vault/items/$id/reviewed',
          body: {'today': today},
        ),
      );
  Future<Revealed> revealItem(String id, String authView) async => _revealed(
    await _api.call(
      'POST',
      '/api/v1/vault/items/$id/reveal',
      body: {'authView': authView},
    ),
  );

  // --- devices (quick unlock) ---
  Future<List<VaultDevice>> devices() async => _list(
    (await _api.call('GET', '/api/v1/vault/devices'))['devices'],
    VaultDevice.fromJson,
  );
  Future<void> registerDevice(Json body) =>
      _api.call('POST', '/api/v1/vault/devices', body: body);
  Future<String> unlockDevice(String id, String auth) async =>
      (await _api.call(
            'POST',
            '/api/v1/vault/devices/$id/unlock',
            body: {'auth': auth},
          ))['wrappedKey']!
          as String;
  Future<void> revokeDevice(String id) =>
      _api.call('DELETE', '/api/v1/vault/devices/$id');

  // --- My IDs ---
  Future<List<IdDocument>> documents() async => _list(
    (await _api.call('GET', '/api/v1/ids'))['documents'],
    IdDocument.fromJson,
  );
  Future<IdDocument> createDocument(Json body) async =>
      IdDocument.fromJson(await _api.call('POST', '/api/v1/ids', body: body));
  Future<IdDocument> renewDocument(String id, Json body) async =>
      IdDocument.fromJson(
        await _api.call('POST', '/api/v1/ids/$id/renew', body: body),
      );
  Future<IdDocument> updateDocument(String id, Json body) async =>
      IdDocument.fromJson(
        await _api.call('PATCH', '/api/v1/ids/$id', body: body),
      );
  Future<void> deleteDocument(String id) =>
      _api.call('DELETE', '/api/v1/ids/$id');
  Future<IdDocument> restoreDocument(String id) async =>
      IdDocument.fromJson(await _api.call('POST', '/api/v1/ids/$id/restore'));
  Future<Revealed> revealDocument(String id, String authView) async =>
      _revealed(
        await _api.call(
          'POST',
          '/api/v1/ids/$id/reveal',
          body: {'authView': authView},
        ),
      );

  static Revealed _revealed(Json j) => (
    secretKeyByView: j['secretKeyByView']! as String,
    secretBlob: j['secretBlob']! as String,
  );
}

final vaultApiProvider = Provider<VaultApi>(
  (ref) => VaultApi(ref.watch(sarvixApiProvider)),
);
