import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme/tokens.g.dart';
import '../../widgets/form_widgets.dart';
import 'generator.dart';
import 'items.dart';
import 'session.dart';
import 'vault_data.dart';
import 'vault_gate.dart';

/// A page pushed on top of a Vault or My IDs screen: protected from
/// screenshots, keeps the Vault awake on touch and closes when it locks.
class VaultPage extends ConsumerWidget {
  const VaultPage({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen(vaultSessionProvider.select((s) => s.unlocked), (_, unlocked) {
      if (!unlocked && Navigator.of(context).canPop()) {
        Navigator.of(context).pop();
      }
    });
    return SecureScreen(
      child: Listener(
        behavior: HitTestBehavior.translucent,
        onPointerDown: (_) => ref.read(vaultSessionProvider.notifier).touch(),
        child: child,
      ),
    );
  }
}

/// Copies [value], then says when the clipboard will be cleared.
Future<void> copyAndTell(
  BuildContext context,
  WidgetRef ref,
  String value,
  String what, {
  String? recordId,
}) async {
  final messenger = ScaffoldMessenger.of(context);
  final seconds = await ref
      .read(vaultSessionProvider.notifier)
      .copySecret(value, recordId: recordId);
  messenger.showSnackBar(
    SnackBar(content: Text('$what copied. Cleared in $seconds seconds.')),
  );
}

class ItemDetailScreen extends ConsumerStatefulWidget {
  const ItemDetailScreen({super.key, required this.id});
  final String id;
  @override
  ConsumerState<ItemDetailScreen> createState() => _ItemDetailScreenState();
}

class _ItemDetailScreenState extends ConsumerState<ItemDetailScreen> {
  ItemSecret? _secret;
  Timer? _hide;
  String? _error;

  @override
  void dispose() {
    _hide?.cancel();
    super.dispose();
  }

  VaultItems get _items => ref.read(vaultItemsProvider.notifier);

  Future<void> _reveal(VaultRow row) async {
    final secret = await withViewPassword(
      context,
      'Enter your view password to show the secrets of ${row.browse.title}.',
      (view) => _items.reveal(row, view),
    );
    if (secret == null || !mounted) return;
    setState(() => _secret = secret);
    _hide?.cancel();
    _hide = Timer(const Duration(seconds: 20), () {
      if (mounted) setState(() => _secret = null);
    });
  }

  Future<void> _copyPassword(VaultRow row) async {
    final secret =
        _secret ??
        await withViewPassword(
          context,
          'Enter your view password to copy the password.',
          (view) => _items.reveal(row, view),
        );
    final password = secret?.password;
    if (password == null || !mounted) return;
    await copyAndTell(context, ref, password, 'Password', recordId: row.id);
  }

  Future<void> _act(Future<void> Function() fn) async {
    try {
      await fn();
    } on Object catch (e) {
      if (mounted) setState(() => _error = vaultError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = ref.watch(vaultItemsProvider).value ?? const [];
    final row = rows.where((r) => r.id == widget.id).firstOrNull;
    if (row == null) {
      return const VaultPage(child: Scaffold(body: SizedBox.shrink()));
    }
    final b = row.browse;
    final t = row.template;
    final s = _secret;
    final trashed = row.item.deletedAt != null;
    final theme = Theme.of(context);
    final muted = TextStyle(color: theme.colorScheme.onSurfaceVariant);

    Widget field(String label, String value, {bool secret = false}) => ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(label, style: muted),
      subtitle: SelectableText(
        value,
        style: secret ? const TextStyle(fontFamily: 'monospace') : null,
      ),
      trailing: secret
          ? IconButton(
              tooltip: 'Copy',
              icon: const Icon(Icons.copy),
              onPressed: () =>
                  copyAndTell(context, ref, value, label, recordId: row.id),
            )
          : null,
    );

    return VaultPage(
      child: Scaffold(
        appBar: AppBar(
          title: Text(b.title),
          actions: [
            if (!trashed)
              IconButton(
                tooltip: row.item.favorite ? 'Unfavourite' : 'Favourite',
                icon: Icon(row.item.favorite ? Icons.star : Icons.star_border),
                onPressed: () => _act(
                  () => _items.updateMeta(row, favorite: !row.item.favorite),
                ),
              ),
            if (!trashed)
              IconButton(
                key: const Key('item-edit'),
                tooltip: 'Edit',
                icon: const Icon(Icons.edit_outlined),
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => ItemEditorScreen(row: row),
                  ),
                ),
              ),
            PopupMenuButton<String>(
              onSelected: (v) => _act(() async {
                switch (v) {
                  case 'archive':
                    await _items.updateMeta(row, archived: !row.item.archived);
                  case 'reviewed':
                    await _items.markReviewed(row);
                  case 'restore':
                    await _items.restore(row);
                  case 'delete':
                    final nav = Navigator.of(context);
                    await _items.delete(row);
                    nav.pop();
                }
              }),
              itemBuilder: (_) => [
                if (!trashed)
                  PopupMenuItem(
                    value: 'archive',
                    child: Text(row.item.archived ? 'Unarchive' : 'Archive'),
                  ),
                if (!trashed && row.item.reviewAt != null)
                  const PopupMenuItem(
                    value: 'reviewed',
                    child: Text('Mark reviewed'),
                  ),
                if (trashed)
                  const PopupMenuItem(value: 'restore', child: Text('Restore')),
                PopupMenuItem(
                  value: 'delete',
                  child: Text(trashed ? 'Delete forever' : 'Move to Trash'),
                ),
              ],
            ),
          ],
        ),
        body: ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            if (_error != null) ErrorBanner(_error!),
            Text('${t.icon}  ${t.label}', style: muted),
            if (row.item.reviewAt != null)
              Padding(
                padding: const EdgeInsets.only(top: SarvixSpacing.sm),
                child: Text('Review by ${row.item.reviewAt}', style: muted),
              ),
            if (b.username != null)
              field(t.username ?? 'Username', b.username!),
            if (b.url != null) field('Website', b.url!),
            for (final f in t.fields)
              if (!f.isSecret && (b.info[f.key] ?? '').isNotEmpty)
                field(f.label, b.info[f.key]!),
            if (b.twoFactor == true) field('Two-step verification', 'On'),
            if (b.tags.isNotEmpty) field('Tags', b.tags.join(', ')),
            const Divider(),
            if (s == null) ...[
              Text(
                'Secrets are hidden. Showing them needs your view password.',
                style: muted,
              ),
              gap,
              Wrap(
                spacing: SarvixSpacing.sm,
                children: [
                  FilledButton.icon(
                    key: const Key('item-reveal'),
                    icon: const Icon(Icons.visibility_outlined),
                    label: const Text('Show secrets'),
                    onPressed: () => _reveal(row),
                  ),
                  if (t.password)
                    OutlinedButton.icon(
                      key: const Key('item-copy-password'),
                      icon: const Icon(Icons.copy),
                      label: const Text('Copy password'),
                      onPressed: () => _copyPassword(row),
                    ),
                ],
              ),
            ] else ...[
              if (s.password != null)
                field('Password', s.password!, secret: true),
              for (final f in t.fields)
                if (f.isSecret && (s.secrets[f.key] ?? '').isNotEmpty)
                  field(f.label, s.secrets[f.key]!, secret: true),
              for (final c in s.custom)
                field(c.label, c.value, secret: c.secret),
              if ((s.notes ?? '').isNotEmpty) field('Notes', s.notes!),
              if (s.history.isNotEmpty)
                ExpansionTile(
                  tilePadding: EdgeInsets.zero,
                  title: Text('Password history (${s.history.length})'),
                  children: [
                    for (final h in s.history)
                      field(
                        'Until ${h.changedAt.substring(0, 10)}',
                        h.password,
                        secret: true,
                      ),
                  ],
                ),
              if (s.attachments.isNotEmpty)
                Text(
                  '${s.attachments.length} encrypted attachment(s). Open them '
                  'on the web.',
                  style: muted,
                ),
              gap,
              Text('Hidden again in 20 seconds.', style: muted),
              TextButton(
                onPressed: () => setState(() => _secret = null),
                child: const Text('Hide now'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

const reviewChoices = [30, 60, 90, 180, 365];

class ItemEditorScreen extends ConsumerStatefulWidget {
  const ItemEditorScreen({super.key, this.row});
  final VaultRow? row;
  @override
  ConsumerState<ItemEditorScreen> createState() => _ItemEditorScreenState();
}

class _ItemEditorScreenState extends ConsumerState<ItemEditorScreen> {
  final _form = GlobalKey<FormState>();
  late String _category = widget.row?.item.category ?? 'login';
  late final _title = TextEditingController(text: widget.row?.browse.title);
  late final _username = TextEditingController(
    text: widget.row?.browse.username,
  );
  late final _url = TextEditingController(text: widget.row?.browse.url);
  late final _tags = TextEditingController(
    text: widget.row?.browse.tags.join(', '),
  );
  final _password = TextEditingController();
  final _notes = TextEditingController();
  final _fields = <String, TextEditingController>{};
  late bool _twoFactor = widget.row?.browse.twoFactor ?? false;
  late int? _reviewEvery = widget.row?.item.reviewEveryDays;
  bool _showPassword = false;
  bool _busy = false;
  String? _error;

  /// The existing secret, loaded with the view password before editing secrets.
  ItemSecret? _secret;
  bool get _isNew => widget.row == null;
  bool get _secretsOpen => _isNew || _secret != null;

  @override
  void dispose() {
    for (final c in [_title, _username, _url, _tags, _password, _notes]) {
      c.dispose();
    }
    for (final c in _fields.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _field(String key, String? initial) =>
      _fields.putIfAbsent(key, () => TextEditingController(text: initial));

  Future<void> _loadSecrets() async {
    final row = widget.row!;
    final secret = await withViewPassword(
      context,
      'Enter your view password to edit the secrets of ${row.browse.title}.',
      (view) => ref.read(vaultItemsProvider.notifier).reveal(row, view),
    );
    if (secret == null || !mounted) return;
    setState(() {
      _secret = secret;
      _password.text = secret.password ?? '';
      _notes.text = secret.notes ?? '';
      for (final e in secret.secrets.entries) {
        _field('s:${e.key}', e.value).text = e.value;
      }
    });
  }

  ItemBrowse _browse(CategoryTemplate t) {
    String? opt(TextEditingController c) =>
        c.text.trim().isEmpty ? null : c.text.trim();
    final info = <String, String>{
      for (final f in t.fields)
        if (!f.isSecret && opt(_field('i:${f.key}', null)) != null)
          f.key: opt(_field('i:${f.key}', null))!,
    };
    final numberField = t.fields
        .where((f) => f.key == 'number' || f.key == 'accountNumber')
        .firstOrNull;
    return ItemBrowse(
      title: _title.text.trim(),
      username: t.username == null ? null : opt(_username),
      url: t.url ? opt(_url) : null,
      tags: _tags.text
          .split(',')
          .map((s) => s.trim())
          .where((s) => s.isNotEmpty)
          .toList(),
      info: info,
      hint: _secretsOpen && numberField != null
          ? maskedHint(_field('s:${numberField.key}', null).text)
          : widget.row?.browse.hint,
      twoFactor: t.password ? _twoFactor : null,
    );
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final t = categoryTemplates[_category]!;
    final browse = _browse(t);
    final items = ref.read(vaultItemsProvider.notifier);
    final row = widget.row;
    final reviewChanged =
        row == null || _reviewEvery != row.item.reviewEveryDays;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (!_secretsOpen) {
        await items.updateMeta(
          row!,
          browse: browse,
          category: _category == row.item.category ? null : _category,
          reviewEveryDays: reviewChanged ? _reviewEvery : null,
          clearReview: reviewChanged && _reviewEvery == null,
        );
      } else {
        final keep = ref
            .read(vaultSessionProvider.notifier)
            .settings
            .historyKeep;
        final base = _secret ?? ItemSecret();
        final next = t.password
            ? base.withPassword(
                _password.text.isEmpty ? null : _password.text,
                keep,
              )
            : (ItemSecret.fromJson(base.toJson())..password = null);
        next.notes = _notes.text.trim().isEmpty ? null : _notes.text;
        next.secrets = {
          for (final f in t.fields)
            if (f.isSecret && _field('s:${f.key}', null).text.isNotEmpty)
              f.key: _field('s:${f.key}', null).text,
        };
        final saved = await withViewPassword(
          context,
          'Enter your view password to save the secrets.',
          (view) => row == null
              ? items.create(
                  view: view,
                  category: _category,
                  browse: browse,
                  secret: next,
                  reviewEveryDays: _reviewEvery,
                )
              : items.updateSecret(
                  view,
                  row,
                  next,
                  browse: browse,
                  category: _category == row.item.category ? null : _category,
                  passwordChanged: base.password != next.password,
                  reviewEveryDays: reviewChanged ? _reviewEvery : null,
                  clearReview: reviewChanged && _reviewEvery == null,
                ),
        );
        if (saved == null) return;
      }
      if (mounted) Navigator.of(context).pop();
    } on Object catch (e) {
      if (mounted) setState(() => _error = vaultError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = categoryTemplates[_category]!;
    final b = widget.row?.browse;
    return VaultPage(
      child: Scaffold(
        appBar: AppBar(
          title: Text(_isNew ? 'Add item' : 'Edit item'),
          actions: [
            TextButton(
              key: const Key('item-save'),
              onPressed: _busy ? null : _save,
              child: const Text('Save'),
            ),
          ],
        ),
        body: Form(
          key: _form,
          child: ListView(
            padding: const EdgeInsets.all(SarvixSpacing.lg),
            children: [
              if (_error != null) ErrorBanner(_error!),
              DropdownButtonFormField<String>(
                key: const Key('item-category'),
                initialValue: _category,
                decoration: const InputDecoration(labelText: 'Kind'),
                items: [
                  for (final e in categoryTemplates.entries)
                    DropdownMenuItem(
                      value: e.key,
                      child: Text('${e.value.icon}  ${e.value.label}'),
                    ),
                ],
                onChanged: (v) => setState(() => _category = v ?? _category),
              ),
              gap,
              TextFormField(
                key: const Key('item-title'),
                controller: _title,
                decoration: const InputDecoration(labelText: 'Title'),
                validator: requiredField,
              ),
              if (t.username != null) ...[
                gap,
                TextFormField(
                  key: const Key('item-username'),
                  controller: _username,
                  autocorrect: false,
                  decoration: InputDecoration(labelText: t.username),
                ),
              ],
              if (t.url) ...[
                gap,
                TextFormField(
                  controller: _url,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  decoration: const InputDecoration(labelText: 'Website'),
                ),
              ],
              for (final f in t.fields)
                if (!f.isSecret) ...[
                  gap,
                  TextFormField(
                    controller: _field('i:${f.key}', b?.info[f.key]),
                    maxLines: f.kind == FieldKind.multiline ? 4 : 1,
                    decoration: InputDecoration(
                      labelText: f.label,
                      hintText: f.kind == FieldKind.month
                          ? 'MM/YY'
                          : f.placeholder,
                    ),
                  ),
                ],
              if (t.password)
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Two-step verification is on'),
                  value: _twoFactor,
                  onChanged: (v) => setState(() => _twoFactor = v),
                ),
              gap,
              TextFormField(
                controller: _tags,
                decoration: const InputDecoration(
                  labelText: 'Tags',
                  hintText: 'Separate with commas',
                ),
              ),
              gap,
              DropdownButtonFormField<int?>(
                initialValue: reviewChoices.contains(_reviewEvery)
                    ? _reviewEvery
                    : null,
                decoration: const InputDecoration(labelText: 'Review every'),
                items: [
                  const DropdownMenuItem(value: null, child: Text('Never')),
                  for (final d in reviewChoices)
                    DropdownMenuItem(value: d, child: Text('$d days')),
                ],
                onChanged: (v) => setState(() => _reviewEvery = v),
              ),
              const Divider(height: SarvixSpacing.xl * 2),
              if (!_secretsOpen)
                OutlinedButton.icon(
                  key: const Key('item-edit-secrets'),
                  icon: const Icon(Icons.lock_open),
                  label: const Text('Edit password and secrets'),
                  onPressed: _loadSecrets,
                )
              else ...[
                if (t.password) ...[
                  TextFormField(
                    key: const Key('item-password'),
                    controller: _password,
                    obscureText: !_showPassword,
                    autocorrect: false,
                    enableSuggestions: false,
                    decoration: InputDecoration(
                      labelText: 'Password',
                      suffixIcon: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                            tooltip: _showPassword ? 'Hide' : 'Show',
                            icon: Icon(
                              _showPassword
                                  ? Icons.visibility_off
                                  : Icons.visibility,
                            ),
                            onPressed: () =>
                                setState(() => _showPassword = !_showPassword),
                          ),
                          IconButton(
                            key: const Key('item-generate'),
                            tooltip: 'Generate',
                            icon: const Icon(Icons.casino_outlined),
                            onPressed: () => setState(() {
                              _password.text = generatePassword();
                              _showPassword = true;
                            }),
                          ),
                        ],
                      ),
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  StrengthMeter(_password.text),
                  gap,
                ],
                for (final f in t.fields)
                  if (f.isSecret) ...[
                    TextFormField(
                      controller: _field('s:${f.key}', null),
                      maxLines: f.kind == FieldKind.secretMultiline ? 4 : 1,
                      obscureText: f.kind == FieldKind.secret,
                      autocorrect: false,
                      enableSuggestions: false,
                      decoration: InputDecoration(labelText: f.label),
                    ),
                    gap,
                  ],
                TextFormField(
                  controller: _notes,
                  maxLines: 5,
                  decoration: const InputDecoration(
                    labelText: 'Notes (encrypted)',
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
