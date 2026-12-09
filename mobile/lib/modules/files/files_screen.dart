import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdfx/pdfx.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../api/api_client.dart';
import '../../api/files.dart';
import '../../theme/tokens.g.dart';
import '../productivity/format.dart';
import 'upload.dart';

String formatSize(int bytes) {
  if (bytes < 1024) return '$bytes B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  var value = bytes / 1024;
  var unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return '${value.toStringAsFixed(value < 10 ? 1 : 0)} ${units[unit]}';
}

IconData fileIcon(StoredFile file) => switch (file.category) {
  'image' => Icons.image_outlined,
  'video' => Icons.movie_outlined,
  'audio' => Icons.audiotrack_outlined,
  'spreadsheet' => Icons.table_chart_outlined,
  'presentation' => Icons.slideshow_outlined,
  'archive' => Icons.folder_zip_outlined,
  _ =>
    extensionOf(file.name) == 'pdf'
        ? Icons.picture_as_pdf_outlined
        : Icons.description_outlined,
};

/// My Files: choose a provider once, then browse, upload, view and tidy the
/// files kept in the person's own Drive or OneDrive.
class FilesScreen extends ConsumerStatefulWidget {
  const FilesScreen({super.key});

  @override
  ConsumerState<FilesScreen> createState() => _FilesScreenState();
}

class _FilesScreenState extends ConsumerState<FilesScreen>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Back from the browser after signing in to the provider.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref.invalidate(storageStatusProvider);
    }
  }

  Future<void> _connect(String provider) async {
    try {
      final url = await ref.read(filesApiProvider).connect(provider);
      if (provider != 'dev') {
        await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
      }
      ref.invalidate(storageStatusProvider);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = ref.watch(storageStatusProvider);
    return status.when(
      loading: () => Scaffold(
        appBar: AppBar(title: const Text('My Files')),
        body: const Center(child: CircularProgressIndicator()),
      ),
      error: (e, _) => Scaffold(
        appBar: AppBar(title: const Text('My Files')),
        body: Center(
          child: TextButton(
            onPressed: () => ref.invalidate(storageStatusProvider),
            child: const Text('Could not load My Files. Tap to retry.'),
          ),
        ),
      ),
      data: (s) => s.connection == null
          ? _Setup(status: s, onConnect: _connect)
          : _Browser(
              connection: s.connection!,
              onReconnect: () => _connect(s.connection!.provider),
            ),
    );
  }
}

class _Setup extends StatelessWidget {
  const _Setup({required this.status, required this.onConnect});
  final StorageStatus status;
  final ValueChanged<String> onConnect;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final providers = [
      for (final id in ['google', 'onedrive', 'dev'])
        if (status.available.containsKey(id)) id,
    ];
    return Scaffold(
      appBar: AppBar(title: const Text('My Files')),
      body: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.xl),
        children: [
          Text(
            'Choose where your files live',
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: SarvixSpacing.sm),
          const Text(
            'Sarvix keeps your documents in your own cloud storage, not on '
            'Sarvix servers. You choose once: the provider cannot be '
            'switched later.',
          ),
          const SizedBox(height: SarvixSpacing.lg),
          for (final id in providers)
            Card(
              child: ListTile(
                key: Key('connect-$id'),
                leading: const Icon(Icons.cloud_outlined),
                title: Text(providerLabels[id]!),
                subtitle: Text(
                  status.available[id]!
                      ? id == 'dev'
                            ? 'Local development only'
                            : 'Opens your browser to sign in'
                      : 'Not set up on this server yet',
                ),
                enabled: status.available[id]!,
                onTap: () => onConnect(id),
              ),
            ),
        ],
      ),
    );
  }
}

class _Browser extends ConsumerStatefulWidget {
  const _Browser({required this.connection, required this.onReconnect});
  final StorageConnection connection;
  final VoidCallback onReconnect;

  @override
  ConsumerState<_Browser> createState() => _BrowserState();
}

class _BrowserState extends ConsumerState<_Browser> {
  String _view = 'all';
  String? _folderId;
  String _query = '';
  FileListing? _listing;
  Object? _error;
  late final UploadQueue _uploads = UploadQueue(
    ref.read(filesApiProvider),
    onUploaded: _load,
  );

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

  FilesApi get _api => ref.read(filesApiProvider);

  Future<void> _load() async {
    try {
      final listing = await _api.list(
        view: _view,
        folderId: _view == 'all' ? _folderId : null,
        q: _query.trim().isEmpty ? null : _query.trim(),
      );
      if (mounted) {
        setState(() {
          _listing = listing;
          _error = null;
        });
      }
    } on Object catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  void _go({String? view, String? folderId}) {
    setState(() {
      _view = view ?? _view;
      _folderId = folderId;
      _listing = null;
    });
    _load();
  }

  Future<void> _act(Future<void> Function() action) async {
    try {
      await action();
      await _load();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _upload({required bool camera}) async {
    final picker = ref.read(uploadPickerProvider);
    final sources = camera ? [?await picker.camera()] : await picker.files();
    if (sources.isNotEmpty) _uploads.add(sources, folderId: _folderId);
  }

  Future<String?> _askName(String title, {String initial = ''}) {
    final controller = TextEditingController(text: initial);
    return showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: TextField(
          key: const Key('name-field'),
          controller: controller,
          autofocus: true,
          onSubmitted: (v) => Navigator.pop(context, v),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('name-save'),
            onPressed: () => Navigator.pop(context, controller.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  Future<void> _trash(StoredFile file) async {
    if (file.linkCount > 0) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Move to Trash?'),
          content: Text(
            '${file.name} is attached to ${file.linkCount} '
            '${file.linkCount == 1 ? 'item' : 'items'}. Moving it to Trash '
            'removes it from ${file.linkCount == 1 ? 'that item' : 'them'} too.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              key: const Key('confirm-trash'),
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Move to Trash'),
            ),
          ],
        ),
      );
      if (ok != true) return;
    }
    await _act(() => _api.trash(file.id, force: file.linkCount > 0));
  }

  Future<void> _fileAction(StoredFile file, String action) async {
    switch (action) {
      case 'rename':
        final name = await _askName('Rename', initial: file.name);
        if (name != null && name.trim().isNotEmpty) {
          await _act(() => _api.update(file.id, {'name': name.trim()}));
        }
      case 'hide' || 'unhide':
        await _act(() => _api.update(file.id, {'hidden': action == 'hide'}));
      case 'trash':
        await _trash(file);
      case 'restore':
        await _act(() => _api.restore(file.id));
      case 'delete':
        final ok = await showDialog<bool>(
          context: context,
          builder: (context) => AlertDialog(
            title: const Text('Delete for good?'),
            content: Text(
              '${file.name} will be removed from your '
              '${widget.connection.label} too. This cannot be undone.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                key: const Key('confirm-delete'),
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Delete'),
              ),
            ],
          ),
        );
        if (ok == true) await _act(() => _api.deleteForever(file.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final conn = widget.connection;
    final listing = _listing;
    final inTrash = _view == 'trash';
    return Scaffold(
      appBar: AppBar(
        title: const Text('My Files'),
        actions: [
          if (_view == 'all')
            IconButton(
              key: const Key('files-new-folder'),
              tooltip: 'New folder',
              icon: const Icon(Icons.create_new_folder_outlined),
              onPressed: () async {
                final name = await _askName('New folder');
                if (name != null && name.trim().isNotEmpty) {
                  await _act(
                    () => _api.createFolder(name.trim(), parentId: _folderId),
                  );
                }
              },
            ),
        ],
      ),
      floatingActionButton: inTrash || !conn.connected
          ? null
          : FloatingActionButton.extended(
              key: const Key('files-upload'),
              icon: const Icon(Icons.upload),
              label: const Text('Upload'),
              onPressed: () => showModalBottomSheet<void>(
                context: context,
                builder: (sheet) => SafeArea(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      ListTile(
                        key: const Key('upload-camera'),
                        leading: const Icon(Icons.photo_camera_outlined),
                        title: const Text('Take a photo'),
                        onTap: () {
                          Navigator.pop(sheet);
                          _upload(camera: true);
                        },
                      ),
                      ListTile(
                        key: const Key('upload-files'),
                        leading: const Icon(Icons.attach_file),
                        title: const Text('Choose files'),
                        onTap: () {
                          Navigator.pop(sheet);
                          _upload(camera: false);
                        },
                      ),
                    ],
                  ),
                ),
              ),
            ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            SarvixSpacing.lg,
            0,
            SarvixSpacing.lg,
            96,
          ),
          children: [
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.cloud_outlined),
              title: Text(conn.label),
              subtitle: Text(
                conn.quotaUsed == null
                    ? conn.accountEmail
                    : conn.quotaTotal == null
                    ? '${formatSize(conn.quotaUsed!)} used'
                    : '${formatSize(conn.quotaUsed!)} of ${formatSize(conn.quotaTotal!)} used',
              ),
            ),
            if (!conn.connected)
              Card(
                color: theme.colorScheme.errorContainer,
                child: ListTile(
                  title: const Text('Sign in again'),
                  subtitle: Text(
                    '${conn.label} no longer accepts the saved sign-in.',
                  ),
                  trailing: TextButton(
                    key: const Key('files-reconnect'),
                    onPressed: widget.onReconnect,
                    child: const Text('Reconnect'),
                  ),
                ),
              ),
            const SizedBox(height: SarvixSpacing.sm),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final (view, label) in const [
                    ('all', 'Files'),
                    ('recent', 'Recent'),
                    ('hidden', 'Hidden'),
                    ('trash', 'Trash'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: SarvixSpacing.sm),
                      child: ChoiceChip(
                        key: Key('files-view-$view'),
                        label: Text(label),
                        selected: _view == view,
                        onSelected: (_) => _go(view: view),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: SarvixSpacing.sm),
            TextField(
              key: const Key('files-search'),
              decoration: const InputDecoration(
                hintText: 'Search by name',
                prefixIcon: Icon(Icons.search),
              ),
              onChanged: (v) => _query = v,
              onSubmitted: (_) => _load(),
            ),
            UploadList(queue: _uploads),
            if (_view == 'all' && listing != null && listing.path.isNotEmpty)
              Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  TextButton(
                    onPressed: () => _go(),
                    child: const Text('My Files'),
                  ),
                  for (final (i, (id, name)) in listing.path.indexed) ...[
                    const Icon(Icons.chevron_right, size: 16),
                    TextButton(
                      onPressed: i == listing.path.length - 1
                          ? null
                          : () => _go(folderId: id),
                      child: Text(name),
                    ),
                  ],
                ],
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.all(SarvixSpacing.lg),
                child: Text(
                  _error is ApiException
                      ? (_error! as ApiException).message
                      : 'Could not load files.',
                ),
              )
            else if (listing == null)
              const Padding(
                padding: EdgeInsets.all(SarvixSpacing.xl),
                child: Center(child: CircularProgressIndicator()),
              )
            else ...[
              for (final folder in listing.folders)
                ListTile(
                  key: Key('folder-${folder.name}'),
                  leading: const Icon(Icons.folder_outlined),
                  title: Text(folder.name),
                  subtitle: Text(
                    '${folder.fileCount} ${folder.fileCount == 1 ? 'file' : 'files'}',
                  ),
                  onTap: () => _go(folderId: folder.id),
                  onLongPress: folder.fileCount == 0
                      ? () => _act(() => _api.deleteFolder(folder.id))
                      : null,
                ),
              for (final file in listing.files)
                ListTile(
                  key: Key('file-${file.name}'),
                  leading: Icon(fileIcon(file)),
                  title: Text(file.name, overflow: TextOverflow.ellipsis),
                  subtitle: Text(
                    [
                      formatSize(file.size),
                      if (file.status == 'missing') 'Missing from storage',
                      if (file.linkCount > 0) 'Attached to ${file.linkCount}',
                    ].join(' · '),
                  ),
                  onTap: inTrash
                      ? null
                      : () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => FileViewerScreen(file: file),
                          ),
                        ),
                  trailing: PopupMenuButton<String>(
                    key: Key('file-menu-${file.name}'),
                    tooltip: 'Actions for ${file.name}',
                    onSelected: (a) => _fileAction(file, a),
                    itemBuilder: (_) => inTrash
                        ? const [
                            PopupMenuItem(
                              value: 'restore',
                              child: Text('Restore'),
                            ),
                            PopupMenuItem(
                              value: 'delete',
                              child: Text('Delete for good'),
                            ),
                          ]
                        : [
                            const PopupMenuItem(
                              value: 'rename',
                              child: Text('Rename'),
                            ),
                            PopupMenuItem(
                              value: file.hidden ? 'unhide' : 'hide',
                              child: Text(file.hidden ? 'Unhide' : 'Hide'),
                            ),
                            const PopupMenuItem(
                              value: 'trash',
                              child: Text('Move to Trash'),
                            ),
                          ],
                  ),
                ),
              if (listing.files.isEmpty && listing.folders.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(SarvixSpacing.xl),
                  child: Text(
                    switch (_view) {
                      'trash' => 'Trash is empty. Files stay here for 30 days.',
                      'hidden' => 'No hidden files.',
                      'recent' => 'Files you open will show here.',
                      _ => 'Nothing here yet. Upload photos and documents.',
                    },
                    textAlign: TextAlign.center,
                    style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

const _textExtensions = {'txt', 'csv', 'md', 'json', 'log', 'tsv'};

/// Read-only viewer: images, PDF and text open here; other types are listed
/// as not previewable yet.
class FileViewerScreen extends ConsumerWidget {
  const FileViewerScreen({super.key, required this.file});
  final StoredFile file;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final api = ref.watch(filesApiProvider);
    final ext = extensionOf(file.name);
    final Widget body;
    if (file.status == 'missing') {
      body = const _Message(
        'This file was removed directly from your storage. Check files in '
        'My Files to tidy up.',
      );
    } else if (file.category == 'image' && ext != 'heic') {
      body = FutureBuilder(
        future: api.client.authHeaders(),
        builder: (context, headers) => headers.hasData
            ? InteractiveViewer(
                maxScale: 6,
                child: Center(
                  child: Image.network(
                    api.contentUrl(file.id),
                    headers: headers.data,
                    errorBuilder: (_, _, _) =>
                        const _Message('This image could not be shown.'),
                  ),
                ),
              )
            : const Center(child: CircularProgressIndicator()),
      );
    } else if (ext == 'pdf') {
      body = FutureBuilder(
        future: api.bytes(file.id),
        builder: (context, data) => data.hasError
            ? const _Message('This PDF could not be opened.')
            : data.hasData
            ? _PdfView(bytes: data.data!)
            : const Center(child: CircularProgressIndicator()),
      );
    } else if (_textExtensions.contains(ext)) {
      body = FutureBuilder(
        future: api.text(file.id),
        builder: (context, data) => data.hasError
            ? const _Message('This file could not be opened.')
            : data.hasData
            ? SingleChildScrollView(
                padding: const EdgeInsets.all(SarvixSpacing.lg),
                child: SelectableText(
                  data.data!,
                  key: const Key('viewer-text'),
                  style: const TextStyle(fontFamily: 'monospace'),
                ),
              )
            : const Center(child: CircularProgressIndicator()),
      );
    } else {
      body = _Message(
        '${file.name} cannot be previewed in the app yet. It is safe in your '
        'storage, and you can open it on the web.',
      );
    }
    return Scaffold(
      appBar: AppBar(title: Text(file.name, overflow: TextOverflow.ellipsis)),
      body: body,
    );
  }
}

class _PdfView extends StatefulWidget {
  const _PdfView({required this.bytes});
  final Uint8List bytes;

  @override
  State<_PdfView> createState() => _PdfViewState();
}

class _PdfViewState extends State<_PdfView> {
  late final _controller = PdfControllerPinch(
    document: PdfDocument.openData(widget.bytes),
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      PdfViewPinch(controller: _controller, onDocumentError: (_) {});
}

class _Message extends StatelessWidget {
  const _Message(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      child: Text(text, textAlign: TextAlign.center),
    ),
  );
}

/// Lists files already in My Files (recent first, or by search) and returns
/// the one the person taps.
class PickFileScreen extends ConsumerStatefulWidget {
  const PickFileScreen({super.key, this.exclude = const {}});
  final Set<String> exclude;

  @override
  ConsumerState<PickFileScreen> createState() => _PickFileScreenState();
}

class _PickFileScreenState extends ConsumerState<PickFileScreen> {
  List<StoredFile>? _files;

  @override
  void initState() {
    super.initState();
    _search('');
  }

  Future<void> _search(String q) async {
    try {
      final listing = await ref
          .read(filesApiProvider)
          .list(
            view: q.trim().isEmpty ? 'recent' : 'all',
            q: q.trim().isEmpty ? null : q.trim(),
          );
      if (mounted) setState(() => _files = listing.files);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final files = (_files ?? const <StoredFile>[])
        .where((f) => f.status == 'ready' && !widget.exclude.contains(f.id))
        .toList();
    return Scaffold(
      appBar: AppBar(title: const Text('Choose from My Files')),
      body: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        children: [
          TextField(
            key: const Key('pick-search'),
            decoration: const InputDecoration(
              hintText: 'Search by name',
              prefixIcon: Icon(Icons.search),
            ),
            onSubmitted: _search,
          ),
          if (_files == null)
            const Padding(
              padding: EdgeInsets.all(SarvixSpacing.xl),
              child: Center(child: CircularProgressIndicator()),
            ),
          for (final file in files)
            ListTile(
              key: Key('pick-${file.name}'),
              leading: Icon(fileIcon(file)),
              title: Text(file.name),
              subtitle: Text(formatSize(file.size)),
              onTap: () => Navigator.pop(context, file),
            ),
          if (_files != null && files.isEmpty)
            const Padding(
              padding: EdgeInsets.all(SarvixSpacing.xl),
              child: Text('No files found.', textAlign: TextAlign.center),
            ),
        ],
      ),
    );
  }
}
