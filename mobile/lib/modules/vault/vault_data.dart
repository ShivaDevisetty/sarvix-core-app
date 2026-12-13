import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/vault.dart';
import 'crypto.dart';
import 'items.dart';
import 'session.dart';

/// An item with its browse part decrypted.
class VaultRow {
  const VaultRow(this.item, this.browse);
  final VaultItem item;
  final ItemBrowse browse;
  String get id => item.id;
  CategoryTemplate get template =>
      categoryTemplates[item.category] ?? categoryTemplates['custom']!;
}

String todayIso([DateTime? now]) =>
    (now ?? DateTime.now()).toIso8601String().substring(0, 10);

String addDays(String date, int days) =>
    DateTime.parse(date)
        .add(Duration(days: days))
        .toIso8601String()
        .substring(0, 10);

/// The decrypted item list and the operations on it. Lives only while the
/// Vault is unlocked: locking drops it.
class VaultItems extends AsyncNotifier<List<VaultRow>> {
  VaultApi get _api => ref.read(vaultApiProvider);
  VaultSession get _session => ref.read(vaultSessionProvider.notifier);

  @override
  Future<List<VaultRow>> build() async {
    final unlocked = ref.watch(vaultSessionProvider.select((s) => s.unlocked));
    if (!unlocked) return const [];
    final items = await _api.items();
    return [for (final i in items) await _decrypt(i)];
  }

  Future<VaultRow> _decrypt(VaultItem i) async {
    try {
      return VaultRow(
        i,
        ItemBrowse.fromJson(
          await _session.openBrowse<Map<String, dynamic>>(
            Aad.itemBrowse(i.id),
            i.browseBlob,
          ),
        ),
      );
    } on VaultCryptoException {
      return VaultRow(i, ItemBrowse(title: '(cannot be decrypted)'));
    }
  }

  void _put(VaultRow row) {
    final list = [...?state.value];
    final at = list.indexWhere((r) => r.id == row.id);
    if (at < 0) {
      list.insert(0, row);
    } else {
      list[at] = row;
    }
    state = AsyncData(list);
  }

  Future<VaultRow> create({
    required String view,
    required String category,
    required ItemBrowse browse,
    required ItemSecret secret,
    int? reviewEveryDays,
  }) async {
    final id = newRecordId();
    final browseBlob = await _session.sealBrowse(
      Aad.itemBrowse(id),
      browse.toJson(),
    );
    final item = await _session.withSecretKey(
      view,
      (key, auth) async => _api.createItem({
        'id': id,
        'category': category,
        'browseBlob': browseBlob,
        'secretBlob': await sealJson(key, secret.toJson(), Aad.itemSecret(id)),
        'reviewEveryDays': ?reviewEveryDays,
        if (reviewEveryDays != null)
          'reviewAt': addDays(todayIso(), reviewEveryDays),
        'authView': auth,
      }),
    );
    final row = VaultRow(item, browse);
    _put(row);
    return row;
  }

  /// Changes what does not need the view password.
  Future<VaultRow> updateMeta(
    VaultRow row, {
    bool? favorite,
    bool? archived,
    ItemBrowse? browse,
    String? category,
    int? reviewEveryDays,
    bool clearReview = false,
  }) async {
    final item = await _api.updateItem(row.id, {
      'version': row.item.version,
      'favorite': ?favorite,
      'archived': ?archived,
      'category': ?category,
      if (browse != null)
        'browseBlob': await _session.sealBrowse(
          Aad.itemBrowse(row.id),
          browse.toJson(),
        ),
      if (clearReview) ...{'reviewEveryDays': null, 'reviewAt': null},
      if (reviewEveryDays != null) ...{
        'reviewEveryDays': reviewEveryDays,
        'reviewAt': addDays(todayIso(), reviewEveryDays),
      },
    });
    final next = VaultRow(item, browse ?? row.browse);
    _put(next);
    return next;
  }

  Future<VaultRow> updateSecret(
    String view,
    VaultRow row,
    ItemSecret secret, {
    required ItemBrowse browse,
    String? category,
    bool passwordChanged = false,
    int? reviewEveryDays,
    bool clearReview = false,
  }) async {
    final browseBlob = await _session.sealBrowse(
      Aad.itemBrowse(row.id),
      browse.toJson(),
    );
    final item = await _session.withSecretKey(
      view,
      (key, auth) async => _api.updateItem(row.id, {
        'version': row.item.version,
        'category': ?category,
        'browseBlob': browseBlob,
        'secretBlob': await sealJson(
          key,
          secret.toJson(),
          Aad.itemSecret(row.id),
        ),
        if (passwordChanged) 'passwordChanged': true,
        if (clearReview) ...{'reviewEveryDays': null, 'reviewAt': null},
        if (reviewEveryDays != null) ...{
          'reviewEveryDays': reviewEveryDays,
          'reviewAt': addDays(todayIso(), reviewEveryDays),
        },
        'authView': auth,
      }),
    );
    final next = VaultRow(item, browse);
    _put(next);
    return next;
  }

  Future<ItemSecret> reveal(VaultRow row, String view) async =>
      ItemSecret.fromJson(await _session.revealItem(row.id, view));

  Future<void> delete(VaultRow row) async {
    await _api.deleteItem(row.id);
    if (row.item.deletedAt != null) {
      state = AsyncData([...?state.value]..removeWhere((r) => r.id == row.id));
    } else {
      ref.invalidateSelf();
      await future;
    }
  }

  Future<VaultRow> restore(VaultRow row) async {
    final next = VaultRow(await _api.restoreItem(row.id), row.browse);
    _put(next);
    return next;
  }

  Future<VaultRow> markReviewed(VaultRow row) async {
    final next = VaultRow(
      await _api.markReviewed(row.id, todayIso()),
      row.browse,
    );
    _put(next);
    return next;
  }
}

final vaultItemsProvider = AsyncNotifierProvider<VaultItems, List<VaultRow>>(
  VaultItems.new,
);
