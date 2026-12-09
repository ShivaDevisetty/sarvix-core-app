import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/productivity.dart';
import '../../theme/tokens.g.dart';
import '../files/attachments.dart';
import '../productivity/format.dart';

/// Notes list: active, archived and recently deleted, with search.
class NotesScreen extends ConsumerStatefulWidget {
  const NotesScreen({super.key});

  @override
  ConsumerState<NotesScreen> createState() => _NotesScreenState();
}

class _NotesScreenState extends ConsumerState<NotesScreen> {
  String _view = 'active';
  String _query = '';
  Timer? _debounce;
  late Future<List<Note>> _notes = _load();

  Future<List<Note>> _load() => ref
      .read(productivityApiProvider)
      .notes(view: _view, q: _query.trim().isEmpty ? null : _query.trim());

  void _reload() => setState(() {
    _notes = _load();
  });

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  Future<void> _open(Note? note) async {
    final api = ref.read(productivityApiProvider);
    try {
      final target = note ?? await api.createNote({'title': ''});
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => NoteEditorScreen(note: target)),
      );
      ref.invalidate(homeProvider);
      _reload();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      floatingActionButton: _view == 'active'
          ? FloatingActionButton.extended(
              key: const Key('new-note'),
              onPressed: () => _open(null),
              icon: const Icon(Icons.add),
              label: const Text('New note'),
            )
          : null,
      body: RefreshIndicator(
        onRefresh: () async => _reload(),
        child: ListView(
          padding: const EdgeInsets.all(SarvixSpacing.xl),
          children: [
            Text('Notes', style: theme.textTheme.headlineSmall),
            const SizedBox(height: SarvixSpacing.lg),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'active', label: Text('Notes')),
                ButtonSegment(value: 'archived', label: Text('Archive')),
                ButtonSegment(value: 'deleted', label: Text('Deleted')),
              ],
              selected: {_view},
              onSelectionChanged: (s) {
                _view = s.first;
                _reload();
              },
            ),
            const SizedBox(height: SarvixSpacing.md),
            TextField(
              key: const Key('note-search'),
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search),
                hintText: 'Search notes',
              ),
              onChanged: (v) {
                _query = v;
                _debounce?.cancel();
                _debounce = Timer(const Duration(milliseconds: 300), _reload);
              },
            ),
            const SizedBox(height: SarvixSpacing.md),
            FutureBuilder<List<Note>>(
              future: _notes,
              builder: (context, snap) {
                if (snap.hasError) {
                  return Text(
                    'Could not load notes.',
                    style: TextStyle(color: theme.colorScheme.error),
                  );
                }
                final notes = snap.data;
                if (notes == null) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (notes.isEmpty) {
                  return Padding(
                    padding: const EdgeInsets.all(SarvixSpacing.xl),
                    child: Text(
                      _view == 'active'
                          ? 'No notes yet. Start one with New note.'
                          : 'Nothing here.',
                      textAlign: TextAlign.center,
                    ),
                  );
                }
                return Column(
                  children: [
                    for (final note in notes)
                      Card(
                        child: ListTile(
                          leading: Container(
                            width: 6,
                            height: 36,
                            decoration: BoxDecoration(
                              color: swatch(note.color, theme.colorScheme),
                              borderRadius: BorderRadius.circular(3),
                            ),
                          ),
                          title: Text(
                            note.title.isEmpty ? 'Untitled' : note.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          subtitle: Text(
                            note.body.isEmpty
                                ? friendlyDate(ymd(note.updatedAt))
                                : plainText(note.body),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                          trailing: _view == 'deleted'
                              ? IconButton(
                                  tooltip: 'Restore',
                                  icon: const Icon(Icons.restore),
                                  onPressed: () async {
                                    try {
                                      await ref
                                          .read(productivityApiProvider)
                                          .restoreNote(note.id);
                                      _reload();
                                    } on Object catch (e) {
                                      if (context.mounted) {
                                        showError(context, e);
                                      }
                                    }
                                  },
                                )
                              : note.pinned
                              ? const Icon(Icons.push_pin, size: 18)
                              : null,
                          onTap: _view == 'deleted' ? null : () => _open(note),
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// Edits one note; changes are saved automatically shortly after typing.
class NoteEditorScreen extends ConsumerStatefulWidget {
  const NoteEditorScreen({super.key, required this.note});
  final Note note;

  @override
  ConsumerState<NoteEditorScreen> createState() => _NoteEditorScreenState();
}

class _NoteEditorScreenState extends ConsumerState<NoteEditorScreen> {
  late final _title = TextEditingController(text: widget.note.title);
  late final _body = TextEditingController(text: widget.note.body);
  late Note _note = widget.note;
  late List<ChecklistItem> _checklist = [...widget.note.checklist];
  Timer? _timer;
  bool _dirty = false;
  bool _saving = false;

  @override
  void dispose() {
    _timer?.cancel();
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  void _changed() {
    if (!_dirty) setState(() => _dirty = true);
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 700), _save);
  }

  Future<void> _save([Json extra = const {}]) async {
    if (mounted) setState(() => _dirty = false);
    final api = ref.read(productivityApiProvider);
    if (mounted) setState(() => _saving = true);
    try {
      final saved = await api.updateNote(_note.id, {
        'title': _title.text,
        'body': _body.text,
        'checklist': [for (final c in _checklist) c.toJson()],
        ...extra,
      });
      if (mounted) setState(() => _note = saved);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    _timer?.cancel();
    setState(() => _dirty = false);
    try {
      await ref.read(productivityApiProvider).deleteNote(_note.id);
      if (mounted) Navigator.of(context).pop();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    // Finish a pending save before leaving, so the list shows the change.
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        _timer?.cancel();
        await _save();
        if (context.mounted) Navigator.of(context).pop();
      },
      child: _scaffold(theme),
    );
  }

  Widget _scaffold(ThemeData theme) {
    return Scaffold(
      appBar: AppBar(
        title: Text(
          _saving ? 'Saving…' : 'Saved',
          style: theme.textTheme.bodySmall,
        ),
        actions: [
          IconButton(
            key: const Key('note-pin'),
            tooltip: _note.pinned ? 'Unpin' : 'Pin',
            icon: Icon(_note.pinned ? Icons.push_pin : Icons.push_pin_outlined),
            onPressed: () => _save({'pinned': !_note.pinned}),
          ),
          IconButton(
            tooltip: _note.archived ? 'Unarchive' : 'Archive',
            icon: Icon(
              _note.archived
                  ? Icons.unarchive_outlined
                  : Icons.archive_outlined,
            ),
            onPressed: () => _save({'archived': !_note.archived}),
          ),
          IconButton(
            key: const Key('note-delete'),
            tooltip: 'Delete',
            icon: const Icon(Icons.delete_outline),
            onPressed: _delete,
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.xl),
        children: [
          TextField(
            key: const Key('note-title'),
            controller: _title,
            style: theme.textTheme.titleLarge,
            decoration: const InputDecoration(
              hintText: 'Title',
              border: InputBorder.none,
            ),
            onChanged: (_) => _changed(),
          ),
          TextField(
            key: const Key('note-body'),
            controller: _body,
            minLines: 6,
            maxLines: null,
            decoration: const InputDecoration(
              hintText: 'Write something… (Markdown works)',
              border: InputBorder.none,
            ),
            onChanged: (_) => _changed(),
          ),
          const SizedBox(height: SarvixSpacing.md),
          Text('Checklist', style: theme.textTheme.titleSmall),
          for (final (i, item) in _checklist.indexed)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: item.done,
              title: Text(
                item.text,
                style: item.done
                    ? const TextStyle(decoration: TextDecoration.lineThrough)
                    : null,
              ),
              secondary: IconButton(
                tooltip: 'Remove item',
                icon: const Icon(Icons.close, size: 18),
                onPressed: () {
                  setState(() => _checklist = [..._checklist]..removeAt(i));
                  _changed();
                },
              ),
              onChanged: (v) {
                setState(
                  () => _checklist = [..._checklist]
                    ..[i] = ChecklistItem(
                      id: item.id,
                      text: item.text,
                      done: v ?? false,
                    ),
                );
                _changed();
              },
            ),
          TextField(
            decoration: const InputDecoration(
              hintText: 'Add item',
              prefixIcon: Icon(Icons.add),
            ),
            onSubmitted: (text) {
              if (text.trim().isEmpty) return;
              setState(
                () => _checklist = [
                  ..._checklist,
                  ChecklistItem(
                    id: DateTime.now().microsecondsSinceEpoch.toRadixString(36),
                    text: text.trim(),
                  ),
                ],
              );
              _changed();
            },
          ),
          if (widget.note.deletedAt == null) ...[
            const SizedBox(height: SarvixSpacing.lg),
            AttachmentsSection(module: 'note', recordId: widget.note.id),
          ],
        ],
      ),
    );
  }
}
