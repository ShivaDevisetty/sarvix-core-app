import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/vault.dart';
import '../vault/crypto.dart';
import '../vault/items.dart';
import '../vault/session.dart';

/// Shown after unlocking (browse key). No full numbers.
class DocBrowse {
  DocBrowse({
    this.holder,
    this.member,
    this.authority,
    this.numberHint,
    Map<String, String>? info,
  }) : info = info ?? {};
  String? holder, member, authority, numberHint;
  Map<String, String> info;

  factory DocBrowse.fromJson(Map<String, dynamic> j) => DocBrowse(
    holder: j['holder'] as String?,
    member: j['member'] as String?,
    authority: j['authority'] as String?,
    numberHint: j['numberHint'] as String?,
    info: {
      for (final e in ((j['info'] as Map?) ?? const {}).entries)
        e.key as String: e.value as String,
    },
  );
  Map<String, dynamic> toJson() => {
    'holder': ?holder,
    'member': ?member,
    'authority': ?authority,
    'numberHint': ?numberHint,
    'info': info,
  };
}

/// Shown only with the view password (secret key).
class DocSecret {
  DocSecret({
    this.number,
    Map<String, String>? secrets,
    List<CustomField>? custom,
    this.notes,
    List<AttachmentRef>? attachments,
  }) : secrets = secrets ?? {},
       custom = custom ?? [],
       attachments = attachments ?? [];
  String? number;
  Map<String, String> secrets;
  List<CustomField> custom;
  String? notes;
  List<AttachmentRef> attachments;

  factory DocSecret.fromJson(Map<String, dynamic> j) => DocSecret(
    number: j['number'] as String?,
    secrets: {
      for (final e in ((j['secrets'] as Map?) ?? const {}).entries)
        e.key as String: e.value as String,
    },
    custom: [
      for (final c in (j['custom'] as List? ?? const []))
        CustomField.fromJson((c as Map).cast<String, dynamic>()),
    ],
    notes: j['notes'] as String?,
    attachments: [
      for (final a in (j['attachments'] as List? ?? const []))
        AttachmentRef.fromJson((a as Map).cast<String, dynamic>()),
    ],
  );
  Map<String, dynamic> toJson() => {
    'number': ?number,
    'secrets': secrets,
    'custom': [for (final c in custom) c.toJson()],
    'notes': ?notes,
    'attachments': [for (final a in attachments) a.toJson()],
  };
}

class DocRow {
  const DocRow(this.doc, this.browse);
  final IdDocument doc;
  final DocBrowse browse;
  String get id => doc.id;
}

/// What the editor sends; the blobs are made here.
class DocInput {
  DocInput({
    required this.type,
    required this.country,
    required this.label,
    required this.issueDate,
    required this.expiryDate,
    required this.lifetime,
    required this.reminderDays,
    required this.browse,
    required this.secret,
  });
  final String type, country, label;
  final String? issueDate, expiryDate;
  final bool lifetime;
  final List<int> reminderDays;
  final DocBrowse browse;
  final DocSecret secret;

  Json meta() => {
    'type': type,
    'country': country,
    'label': label,
    'issueDate': issueDate,
    'expiryDate': lifetime ? null : expiryDate,
    'lifetime': lifetime,
    'reminderDays': reminderDays,
  };
}

class IdDocs extends AsyncNotifier<List<DocRow>> {
  VaultApi get _api => ref.read(vaultApiProvider);
  VaultSession get _session => ref.read(vaultSessionProvider.notifier);

  @override
  Future<List<DocRow>> build() async {
    final unlocked = ref.watch(vaultSessionProvider.select((s) => s.unlocked));
    if (!unlocked) return const [];
    final docs = await _api.documents();
    return [for (final d in docs) await _open(d)];
  }

  Future<DocRow> _open(IdDocument d) async {
    try {
      return DocRow(
        d,
        DocBrowse.fromJson(
          await _session.openBrowse<Map<String, dynamic>>(
            Aad.idBrowse(d.id),
            d.browseBlob,
          ),
        ),
      );
    } on VaultCryptoException {
      return DocRow(d, DocBrowse());
    }
  }

  Future<Json> _body(
    String id,
    DocInput input,
    List<int> key,
    String auth,
  ) async => {
    'id': id,
    ...input.meta(),
    'browseBlob': await _session.sealBrowse(
      Aad.idBrowse(id),
      input.browse.toJson(),
    ),
    'secretBlob': await sealJson(key, input.secret.toJson(), Aad.idSecret(id)),
    'authView': auth,
  };

  Future<DocRow> create(String view, DocInput input) async {
    final id = newRecordId();
    final doc = await _session.withSecretKey(
      view,
      (key, auth) async =>
          _api.createDocument(await _body(id, input, key, auth)),
    );
    ref.invalidateSelf();
    return DocRow(doc, input.browse);
  }

  Future<DocRow> renew(String view, DocRow old, DocInput input) async {
    final id = newRecordId();
    final doc = await _session.withSecretKey(
      view,
      (key, auth) async =>
          _api.renewDocument(old.id, await _body(id, input, key, auth)),
    );
    ref.invalidateSelf();
    return DocRow(doc, input.browse);
  }

  Future<void> updateMeta(DocRow row, Json meta, {DocBrowse? browse}) async {
    await _api.updateDocument(row.id, {
      'version': row.doc.version,
      ...meta,
      if (browse != null)
        'browseBlob': await _session.sealBrowse(
          Aad.idBrowse(row.id),
          browse.toJson(),
        ),
    });
    ref.invalidateSelf();
  }

  Future<void> updateSecret(String view, DocRow row, DocInput input) async {
    await _session.withSecretKey(
      view,
      (key, auth) async => _api.updateDocument(row.id, {
        'version': row.doc.version,
        ...input.meta(),
        'browseBlob': await _session.sealBrowse(
          Aad.idBrowse(row.id),
          input.browse.toJson(),
        ),
        'secretBlob': await sealJson(
          key,
          input.secret.toJson(),
          Aad.idSecret(row.id),
        ),
        'authView': auth,
      }),
    );
    ref.invalidateSelf();
  }

  Future<DocSecret> reveal(DocRow row, String view) async =>
      DocSecret.fromJson(await _session.revealDocument(row.id, view));

  Future<void> delete(DocRow row) async {
    await _api.deleteDocument(row.id);
    ref.invalidateSelf();
  }

  Future<void> restore(DocRow row) async {
    await _api.restoreDocument(row.id);
    ref.invalidateSelf();
  }
}

final idDocsProvider = AsyncNotifierProvider<IdDocs, List<DocRow>>(IdDocs.new);
