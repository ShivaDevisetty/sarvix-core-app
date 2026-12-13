import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api_client.dart';

// Models and calls for My Files (contract/openapi.json, docs/adr/0013): the
// storage connection, files, folders and attachments. Only the fields the
// app shows are parsed.

typedef Json = Map<String, Object?>;

List<T> _list<T>(Object? raw, T Function(Json) parse) =>
    ((raw as List<Object?>?) ?? const [])
        .map((e) => parse(e! as Json))
        .toList();

DateTime? _instant(Object? raw) =>
    raw == null ? null : DateTime.parse(raw as String).toLocal();

/// Mirrors MAX_FILE_SIZE in web/src/contract/files.ts.
const maxFileSize = 250 * 1024 * 1024;

const providerLabels = {
  'google': 'Google Drive',
  'onedrive': 'OneDrive',
  'dev': 'Development storage',
};

class StorageConnection {
  const StorageConnection({
    required this.provider,
    required this.accountEmail,
    required this.status,
    required this.quotaUsed,
    required this.quotaTotal,
  });
  final String provider;
  final String accountEmail;
  final String status;
  final int? quotaUsed;
  final int? quotaTotal;

  bool get connected => status == 'connected';
  String get label => providerLabels[provider] ?? provider;

  factory StorageConnection.fromJson(Json j) => StorageConnection(
    provider: j['provider']! as String,
    accountEmail: j['accountEmail']! as String,
    status: j['status']! as String,
    quotaUsed: (j['quotaUsed'] as num?)?.toInt(),
    quotaTotal: (j['quotaTotal'] as num?)?.toInt(),
  );
}

class StorageStatus {
  const StorageStatus({required this.connection, required this.available});
  final StorageConnection? connection;

  /// Provider id → whether this server is set up for it.
  final Map<String, bool> available;

  factory StorageStatus.fromJson(Json j) => StorageStatus(
    connection: j['connection'] == null
        ? null
        : StorageConnection.fromJson(j['connection']! as Json),
    available: {
      for (final p in (j['providers'] as List<Object?>? ?? const []))
        (p! as Json)['id']! as String: (p as Json)['available']! as bool,
    },
  );
}

class StoredFile {
  const StoredFile({
    required this.id,
    required this.name,
    required this.mimeType,
    required this.category,
    required this.size,
    required this.folderId,
    required this.status,
    required this.hidden,
    required this.linkCount,
    required this.deletedAt,
    required this.createdAt,
  });
  final String id;
  final String name;
  final String mimeType;
  final String category;
  final int size;
  final String? folderId;
  final String status;
  final bool hidden;
  final int linkCount;
  final DateTime? deletedAt;
  final DateTime createdAt;

  factory StoredFile.fromJson(Json j) => StoredFile(
    id: j['id']! as String,
    name: j['name']! as String,
    mimeType: j['mimeType']! as String,
    category: j['category']! as String,
    size: (j['size']! as num).toInt(),
    folderId: j['folderId'] as String?,
    status: j['status']! as String,
    hidden: j['hidden']! as bool,
    linkCount: (j['linkCount'] as num? ?? 0).toInt(),
    deletedAt: _instant(j['deletedAt']),
    createdAt: _instant(j['createdAt'])!,
  );
}

class FolderInfo {
  const FolderInfo({
    required this.id,
    required this.name,
    required this.fileCount,
  });
  final String id;
  final String name;
  final int fileCount;

  factory FolderInfo.fromJson(Json j) => FolderInfo(
    id: j['id']! as String,
    name: j['name']! as String,
    fileCount: (j['fileCount'] as num? ?? 0).toInt(),
  );
}

class FileListing {
  const FileListing({
    required this.files,
    required this.folders,
    required this.path,
  });
  final List<StoredFile> files;
  final List<FolderInfo> folders;

  /// Breadcrumb from the top level down to the current folder.
  final List<(String, String)> path;

  factory FileListing.fromJson(Json j) => FileListing(
    files: _list(j['files'], StoredFile.fromJson),
    folders: _list(j['folders'], FolderInfo.fromJson),
    path: [
      for (final p in (j['path'] as List<Object?>? ?? const []))
        ((p! as Json)['id']! as String, (p as Json)['name']! as String),
    ],
  );
}

/// `POST /files/uploads`: either the same content is already in My Files, or
/// an upload URL to PUT the bytes to.
sealed class StartedUpload {
  const StartedUpload(this.file);
  final StoredFile file;
}

class DuplicateUpload extends StartedUpload {
  const DuplicateUpload(super.file);
}

class PendingUpload extends StartedUpload {
  const PendingUpload(super.file, this.url, this.chunkSize);
  final String url;
  final int chunkSize;
}

class FilesApi {
  FilesApi(this._api);
  final SarvixApi _api;

  SarvixApi get client => _api;

  static String _q(Map<String, String?> params) {
    final entries = params.entries.where((e) => e.value != null);
    if (entries.isEmpty) return '';
    return '?${entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value!)}').join('&')}';
  }

  // Storage
  Future<StorageStatus> status() async =>
      StorageStatus.fromJson(await _api.call('GET', '/api/v1/storage'));

  /// Returns the URL to open in a browser to sign in to the provider. The
  /// development provider connects at once and returns the My Files page.
  Future<String> connect(String provider) async =>
      (await _api.call(
            'POST',
            '/api/v1/storage/connect',
            body: {'provider': provider},
          ))['url']!
          as String;

  Future<void> sync() => _api.call('POST', '/api/v1/storage/sync');

  // Files and folders
  Future<FileListing> list({
    String view = 'all',
    String? folderId,
    String? q,
  }) async => FileListing.fromJson(
    await _api.call(
      'GET',
      '/api/v1/files${_q({'view': view, 'folderId': folderId, 'q': q})}',
    ),
  );

  Future<StoredFile> update(String id, Json body) async => StoredFile.fromJson(
    await _api.call('PATCH', '/api/v1/files/$id', body: body),
  );

  /// Moves a file to Trash. Throws [ApiException] `file_linked` when it is
  /// attached to records, unless [force].
  Future<void> trash(String id, {bool force = false}) =>
      _api.call('DELETE', '/api/v1/files/$id${force ? '?force=1' : ''}');

  Future<void> restore(String id) =>
      _api.call('POST', '/api/v1/files/$id/restore');

  Future<void> deleteForever(String id) =>
      _api.call('DELETE', '/api/v1/files/$id/permanent');

  Future<FolderInfo> createFolder(String name, {String? parentId}) async =>
      FolderInfo.fromJson(
        await _api.call(
          'POST',
          '/api/v1/files/folders',
          body: {'name': name, 'parentId': parentId},
        ),
      );

  Future<void> deleteFolder(String id) =>
      _api.call('DELETE', '/api/v1/files/folders/$id');

  // Uploads
  Future<StartedUpload> startUpload(Json body) async {
    final j = await _api.call('POST', '/api/v1/files/uploads', body: body);
    final file = StoredFile.fromJson(j['file']! as Json);
    if (j['kind'] == 'duplicate') return DuplicateUpload(file);
    final upload = j['upload']! as Json;
    return PendingUpload(
      file,
      upload['url']! as String,
      (upload['chunkSize']! as num).toInt(),
    );
  }

  Future<StoredFile> complete(String id, String providerFileId) async =>
      StoredFile.fromJson(
        await _api.call(
          'POST',
          '/api/v1/files/$id/complete',
          body: {'providerFileId': providerFileId},
        ),
      );

  Future<void> cancel(String id) =>
      _api.call('POST', '/api/v1/files/$id/cancel');

  // Content
  String contentPath(String id, {bool thumb = false}) =>
      '/api/v1/files/$id/content${thumb ? '?thumb=1' : ''}';

  String contentUrl(String id, {bool thumb = false}) =>
      '${_api.baseUrl}${contentPath(id, thumb: thumb)}';

  Future<Uint8List> bytes(String id, {int? limit}) async {
    final response = await _api.raw(
      'GET',
      contentPath(id),
      headers: {if (limit != null) 'range': 'bytes=0-${limit - 1}'},
    );
    return response.bodyBytes;
  }

  Future<String> text(String id, {int limit = 1024 * 1024}) async =>
      utf8.decode(await bytes(id, limit: limit), allowMalformed: true);

  // Attachments
  Future<List<StoredFile>> attachments(
    String module,
    String recordId,
  ) async => _list(
    (await _api.call(
      'GET',
      '/api/v1/files/attachments${_q({'module': module, 'recordId': recordId})}',
    ))['files'],
    StoredFile.fromJson,
  );

  Future<void> link(String fileId, String module, String recordId) => _api.call(
    'POST',
    '/api/v1/files/attachments',
    body: {'fileId': fileId, 'module': module, 'recordId': recordId},
  );

  Future<void> unlink(String fileId, String module, String recordId) =>
      _api.call(
        'DELETE',
        '/api/v1/files/attachments',
        body: {'fileId': fileId, 'module': module, 'recordId': recordId},
      );
}

final filesApiProvider = Provider<FilesApi>(
  (ref) => FilesApi(ref.watch(sarvixApiProvider)),
);

final storageStatusProvider = FutureProvider.autoDispose<StorageStatus>(
  (ref) => ref.watch(filesApiProvider).status(),
);
