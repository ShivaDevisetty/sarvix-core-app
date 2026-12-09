import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../../api/files.dart';

/// Something to upload: a file on the device or bytes in memory. [read]
/// streams the byte range [start, end).
abstract class UploadSource {
  String get name;
  int get size;
  Stream<List<int>> read([int? start, int? end]);
}

class DeviceFileSource implements UploadSource {
  DeviceFileSource(this.path, {String? name})
    : name = name ?? path.split(Platform.pathSeparator).last,
      size = File(path).lengthSync();
  final String path;
  @override
  final String name;
  @override
  final int size;
  @override
  Stream<List<int>> read([int? start, int? end]) =>
      File(path).openRead(start, end);
}

class BytesSource implements UploadSource {
  BytesSource(this.name, this.bytes);
  @override
  final String name;
  final Uint8List bytes;
  @override
  int get size => bytes.length;
  @override
  Stream<List<int>> read([int? start, int? end]) =>
      Stream.value(bytes.sublist(start ?? 0, end ?? bytes.length));
}

/// Picks files with the platform pickers. Tests replace it through
/// [uploadPickerProvider].
class UploadPicker {
  const UploadPicker();

  /// One photo from the camera, or null when the person cancels.
  Future<UploadSource?> camera() async {
    final photo = await ImagePicker().pickImage(
      source: ImageSource.camera,
      imageQuality: 90,
    );
    return photo == null
        ? null
        : DeviceFileSource(photo.path, name: photo.name);
  }

  Future<List<UploadSource>> files() async {
    final picked = await FilePicker.pickFiles();
    return [
      for (final f in picked)
        if (f.path != null) DeviceFileSource(f.path!, name: f.name),
    ];
  }
}

final uploadPickerProvider = Provider<UploadPicker>(
  (ref) => const UploadPicker(),
);

const _mimeTypes = {
  'pdf': 'application/pdf',
  'jpg': 'image/jpeg',
  'jpeg': 'image/jpeg',
  'png': 'image/png',
  'gif': 'image/gif',
  'webp': 'image/webp',
  'heic': 'image/heic',
  'txt': 'text/plain',
  'csv': 'text/csv',
  'md': 'text/markdown',
  'json': 'application/json',
  'mp4': 'video/mp4',
  'mov': 'video/quicktime',
  'mp3': 'audio/mpeg',
  'm4a': 'audio/mp4',
  'zip': 'application/zip',
  'docx':
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

String extensionOf(String name) {
  final dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.substring(dot + 1).toLowerCase();
}

String mimeTypeFor(String name) =>
    _mimeTypes[extensionOf(name)] ?? 'application/octet-stream';

Future<String> sha256Of(UploadSource source) async =>
    (await sha256.bind(source.read()).first).toString();

Future<Uint8List> _collect(Stream<List<int>> stream) async {
  final builder = BytesBuilder(copy: false);
  await for (final part in stream) {
    builder.add(part);
  }
  return builder.takeBytes();
}

/// Uploads [source] to the person's storage: hash, ask the server for an
/// upload URL (or learn the content is already there), PUT the bytes in
/// chunks straight to the provider, then let the server verify the result.
Future<StartedUpload> uploadSource(
  FilesApi api,
  UploadSource source, {
  String? folderId,
  (String, String)? attachTo,
  bool allowDuplicate = false,
  void Function(double progress)? onProgress,
}) async {
  if (source.size == 0) {
    throw ApiException(400, '${source.name} is empty.');
  }
  if (source.size > maxFileSize) {
    throw ApiException(413, '${source.name} is larger than 250 MB.');
  }
  final started = await api.startUpload({
    'name': source.name,
    'size': source.size,
    'mimeType': mimeTypeFor(source.name),
    'sha256': await sha256Of(source),
    'folderId': ?folderId,
    if (attachTo != null)
      'attachTo': {'module': attachTo.$1, 'recordId': attachTo.$2},
    if (allowDuplicate) 'allowDuplicate': true,
  });
  if (started is! PendingUpload) return started;

  try {
    String? providerFileId;
    var start = 0;
    while (start < source.size) {
      final end = (start + started.chunkSize).clamp(0, source.size);
      final response = await api.client.putChunk(
        started.url,
        await _collect(source.read(start, end)),
        {'content-range': 'bytes $start-${end - 1}/${source.size}'},
      );
      switch (response.statusCode) {
        case 308 || 202:
          // Google reports what it kept in a Range header; continue from there.
          final kept = RegExp(r'bytes=0-(\d+)')
              .firstMatch(response.headers['range'] ?? '');
          start = kept != null ? int.parse(kept.group(1)!) + 1 : end;
        case 200 || 201:
          final body = jsonDecode(response.body) as Map<String, Object?>;
          providerFileId = body['id'] as String?;
          start = source.size;
        default:
          throw ApiException(
            response.statusCode,
            'Your storage did not accept ${source.name}. Try again.',
          );
      }
      onProgress?.call(start / source.size);
    }
    if (providerFileId == null) {
      throw ApiException(502, 'Your storage did not confirm the upload.');
    }
    return PendingUpload(
      await api.complete(started.file.id, providerFileId),
      started.url,
      started.chunkSize,
    );
  } on Object {
    try {
      await api.cancel(started.file.id);
    } on Object {
      // best effort; abandoned uploads are cleaned up by the server
    }
    rethrow;
  }
}

class UploadItem {
  UploadItem(this.source);
  final UploadSource source;
  double progress = 0;
  String? error;
  bool done = false;
  bool duplicate = false;
}

/// Runs uploads one after another and reports progress to the screen.
class UploadQueue extends ChangeNotifier {
  UploadQueue(this.api, {required this.onUploaded});
  final FilesApi api;
  final VoidCallback onUploaded;
  final items = <UploadItem>[];
  bool _running = false;
  bool _disposed = false;

  void add(
    Iterable<UploadSource> sources, {
    String? folderId,
    (String, String)? attachTo,
  }) {
    for (final s in sources) {
      items.add(UploadItem(s));
    }
    notifyListeners();
    _run(folderId: folderId, attachTo: attachTo);
  }

  void dismiss(UploadItem item) {
    items.remove(item);
    notifyListeners();
  }

  Future<void> _run({String? folderId, (String, String)? attachTo}) async {
    if (_running) return;
    _running = true;
    while (true) {
      final next = items
          .where((i) => !i.done && i.error == null && i.progress == 0)
          .firstOrNull;
      if (next == null || _disposed) break;
      next.progress = 0.01;
      notifyListeners();
      try {
        final result = await uploadSource(
          api,
          next.source,
          folderId: folderId,
          attachTo: attachTo,
          onProgress: (p) {
            next.progress = p;
            if (!_disposed) notifyListeners();
          },
        );
        next
          ..done = true
          ..duplicate = result is DuplicateUpload;
        if (!_disposed) onUploaded();
      } on ApiException catch (e) {
        next.error = e.message;
      } on Object {
        next.error = 'Upload failed. Check your connection and try again.';
      }
      if (!_disposed) notifyListeners();
    }
    _running = false;
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

/// Progress rows for a running [UploadQueue].
class UploadList extends StatelessWidget {
  const UploadList({super.key, required this.queue});
  final UploadQueue queue;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: queue,
    builder: (context, _) => Column(
      children: [
        for (final item in queue.items)
          ListTile(
            dense: true,
            leading: Icon(
              item.error != null
                  ? Icons.error_outline
                  : item.done
                  ? Icons.check_circle_outline
                  : Icons.upload_outlined,
            ),
            title: Text(item.source.name, overflow: TextOverflow.ellipsis),
            subtitle: item.error != null
                ? Text(item.error!)
                : item.duplicate
                ? const Text('Already in My Files; using that copy')
                : item.done
                ? null
                : LinearProgressIndicator(value: item.progress),
            trailing: item.done || item.error != null
                ? IconButton(
                    tooltip: 'Dismiss',
                    icon: const Icon(Icons.close),
                    onPressed: () => queue.dismiss(item),
                  )
                : null,
          ),
      ],
    ),
  );
}
