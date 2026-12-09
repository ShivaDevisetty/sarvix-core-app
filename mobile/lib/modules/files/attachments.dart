import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/files.dart';
import '../productivity/format.dart';
import 'files_screen.dart';
import 'upload.dart';

/// The attachment strip every module reuses: a camera icon (one photo) and
/// an attachment icon (upload from the device or choose from My Files).
/// Attachments are links to files in My Files, so renaming or moving a file
/// never breaks them.
class AttachmentsSection extends ConsumerStatefulWidget {
  const AttachmentsSection({
    super.key,
    required this.module,
    required this.recordId,
  });

  /// `note`, `task` or `event`.
  final String module;
  final String recordId;

  @override
  ConsumerState<AttachmentsSection> createState() => _AttachmentsState();
}

class _AttachmentsState extends ConsumerState<AttachmentsSection> {
  List<StoredFile>? _files;
  bool? _connected;
  late final UploadQueue _uploads = UploadQueue(
    ref.read(filesApiProvider),
    onUploaded: _load,
  );

  FilesApi get _api => ref.read(filesApiProvider);
  (String, String) get _target => (widget.module, widget.recordId);

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _uploads.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final status = await _api.status();
      final files = status.connection == null
          ? const <StoredFile>[]
          : await _api.attachments(widget.module, widget.recordId);
      if (mounted) {
        setState(() {
          _connected = status.connection?.connected ?? false;
          _files = files;
        });
      }
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _camera() async {
    final photo = await ref.read(uploadPickerProvider).camera();
    if (photo != null) _uploads.add([photo], attachTo: _target);
  }

  Future<void> _attachMenu() async {
    final choice = await showModalBottomSheet<String>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              key: const Key('attach-upload'),
              leading: const Icon(Icons.upload_outlined),
              title: const Text('Upload from this device'),
              onTap: () => Navigator.pop(sheet, 'upload'),
            ),
            ListTile(
              key: const Key('attach-existing'),
              leading: const Icon(Icons.folder_outlined),
              title: const Text('Choose from My Files'),
              onTap: () => Navigator.pop(sheet, 'existing'),
            ),
          ],
        ),
      ),
    );
    if (!mounted || choice == null) return;
    if (choice == 'upload') {
      final files = await ref.read(uploadPickerProvider).files();
      if (files.isNotEmpty) _uploads.add(files, attachTo: _target);
      return;
    }
    final picked = await Navigator.of(context).push<StoredFile>(
      MaterialPageRoute(
        builder: (_) => PickFileScreen(
          exclude: {for (final f in _files ?? const <StoredFile>[]) f.id},
        ),
      ),
    );
    if (picked == null) return;
    try {
      await _api.link(picked.id, widget.module, widget.recordId);
      await _load();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _detach(StoredFile file) async {
    try {
      await _api.unlink(file.id, widget.module, widget.recordId);
      await _load();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: Text('Attachments', style: theme.textTheme.titleSmall),
            ),
            if (_connected == true) ...[
              IconButton(
                key: const Key('attach-camera'),
                tooltip: 'Take a photo',
                icon: const Icon(Icons.photo_camera_outlined),
                onPressed: _camera,
              ),
              IconButton(
                key: const Key('attach-file'),
                tooltip: 'Attach a file',
                icon: const Icon(Icons.attach_file),
                onPressed: _attachMenu,
              ),
            ],
          ],
        ),
        if (_connected == false)
          Text(
            'Connect your storage in My Files (Menu) to attach photos and '
            'documents.',
            style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
          ),
        UploadList(queue: _uploads),
        for (final file in _files ?? const <StoredFile>[])
          ListTile(
            key: Key('attachment-${file.name}'),
            contentPadding: EdgeInsets.zero,
            leading: Icon(fileIcon(file)),
            title: Text(file.name, overflow: TextOverflow.ellipsis),
            subtitle: Text(
              file.status == 'missing'
                  ? 'Missing from storage'
                  : formatSize(file.size),
            ),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => FileViewerScreen(file: file),
              ),
            ),
            trailing: IconButton(
              tooltip: 'Remove from this item (stays in My Files)',
              icon: const Icon(Icons.close),
              onPressed: () => _detach(file),
            ),
          ),
      ],
    );
  }
}
