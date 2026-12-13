import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme/tokens.g.dart';
import '../../widgets/form_widgets.dart';
import '../vault/item_screens.dart' show VaultPage, copyAndTell;
import '../vault/vault_gate.dart';
import 'ids_data.dart';
import 'mrz.dart';
import 'scanner.dart';
import 'templates.dart';

class DocDetailScreen extends ConsumerStatefulWidget {
  const DocDetailScreen({super.key, required this.id});
  final String id;
  @override
  ConsumerState<DocDetailScreen> createState() => _DocDetailScreenState();
}

class _DocDetailScreenState extends ConsumerState<DocDetailScreen> {
  DocSecret? _secret;
  Timer? _hide;
  String? _error;

  IdDocs get _docs => ref.read(idDocsProvider.notifier);

  @override
  void dispose() {
    _hide?.cancel();
    super.dispose();
  }

  Future<void> _reveal(DocRow row) async {
    final s = await withViewPassword(
      context,
      'Enter your view password to show the full details of ${row.doc.label}.',
      (view) => _docs.reveal(row, view),
    );
    if (s == null || !mounted) return;
    setState(() => _secret = s);
    _hide?.cancel();
    _hide = Timer(const Duration(seconds: 20), () {
      if (mounted) setState(() => _secret = null);
    });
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
    final rows = ref.watch(idDocsProvider).value ?? const [];
    final row = rows.where((r) => r.id == widget.id).firstOrNull;
    if (row == null) {
      return const VaultPage(child: Scaffold(body: SizedBox.shrink()));
    }
    final d = row.doc;
    final b = row.browse;
    final t = templateFor(d.type, d.country);
    final s = _secret;
    final trashed = d.deletedAt != null;
    final theme = Theme.of(context);
    final muted = TextStyle(color: theme.colorScheme.onSurfaceVariant);
    final replacedBy = rows.where((r) => r.doc.replacesId == d.id).firstOrNull;
    final replaces = rows.where((r) => r.id == d.replacesId).firstOrNull;

    Widget field(String label, String value, {bool secret = false}) => ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(label, style: muted),
      subtitle: SelectableText(value),
      trailing: secret
          ? IconButton(
              tooltip: 'Copy',
              icon: const Icon(Icons.copy),
              onPressed: () =>
                  copyAndTell(context, ref, value, label, recordId: d.id),
            )
          : null,
    );

    void open(Widget page) =>
        Navigator.of(context)
            .push(MaterialPageRoute<void>(builder: (_) => page));

    return VaultPage(
      child: Scaffold(
        appBar: AppBar(
          title: Text(d.label),
          actions: [
            if (!trashed && d.status != 'renewed')
              IconButton(
                key: const Key('doc-edit'),
                tooltip: 'Edit',
                icon: const Icon(Icons.edit_outlined),
                onPressed: () => open(DocEditorScreen(row: row)),
              ),
            PopupMenuButton<String>(
              onSelected: (v) => _act(() async {
                switch (v) {
                  case 'renew':
                    open(DocEditorScreen(row: row, renew: true));
                  case 'pending':
                    await _docs.updateMeta(row, {
                      'status': d.status == 'renewal_pending'
                          ? 'active'
                          : 'renewal_pending',
                    });
                  case 'archive':
                    await _docs.updateMeta(row, {
                      'status': d.status == 'archived' ? 'active' : 'archived',
                    });
                  case 'restore':
                    await _docs.restore(row);
                  case 'delete':
                    final nav = Navigator.of(context);
                    await _docs.delete(row);
                    nav.pop();
                }
              }),
              itemBuilder: (_) => [
                if (!trashed && d.status != 'renewed') ...[
                  const PopupMenuItem(
                    value: 'renew',
                    child: Text('Add renewed document'),
                  ),
                  PopupMenuItem(
                    value: 'pending',
                    child: Text(
                      d.status == 'renewal_pending'
                          ? 'Renewal no longer pending'
                          : 'Mark renewal pending',
                    ),
                  ),
                  PopupMenuItem(
                    value: 'archive',
                    child: Text(
                      d.status == 'archived' ? 'Unarchive' : 'Archive',
                    ),
                  ),
                ],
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
            Text('${typeLabel(d.type)} · ${d.country}', style: muted),
            if (d.status == 'renewed')
              Text('Renewed: kept as history', style: muted),
            if (b.holder != null) field('Holder', b.holder!),
            if (b.member != null) field('Family member', b.member!),
            if (b.authority != null) field('Issued by', b.authority!),
            field(
              t.number,
              s?.number ?? b.numberHint ?? '—',
              secret: s?.number != null,
            ),
            if (d.issueDate != null) field('Issued', d.issueDate!),
            field('Expires', d.lifetime ? 'No expiry' : d.expiryDate ?? '—'),
            if (!d.lifetime && d.expiryDate != null)
              field('Reminders', '${d.reminderDays.join(', ')} days before'),
            for (final f in t.fields)
              if (!f.secret && (b.info[f.key] ?? '').isNotEmpty)
                field(f.label, b.info[f.key]!),
            if (replaces != null)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Replaces'),
                subtitle: Text(
                  '${replaces.doc.label} (expired ${replaces.doc.expiryDate ?? '—'})',
                ),
                onTap: () => open(DocDetailScreen(id: replaces.id)),
              ),
            if (replacedBy != null)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Renewed as'),
                subtitle: Text(replacedBy.doc.label),
                onTap: () => open(DocDetailScreen(id: replacedBy.id)),
              ),
            const Divider(),
            if (s == null)
              FilledButton.icon(
                key: const Key('doc-reveal'),
                icon: const Icon(Icons.visibility_outlined),
                label: const Text('Show full details'),
                onPressed: () => _reveal(row),
              )
            else ...[
              for (final f in t.fields)
                if (f.secret && (s.secrets[f.key] ?? '').isNotEmpty)
                  field(f.label, s.secrets[f.key]!, secret: true),
              for (final c in s.custom)
                field(c.label, c.value, secret: c.secret),
              if ((s.notes ?? '').isNotEmpty) field('Notes', s.notes!),
              if (s.attachments.isNotEmpty)
                Text(
                  '${s.attachments.length} encrypted attachment(s). Open them on the web.',
                  style: muted,
                ),
              gap,
              Text('Hidden again in 20 seconds.', style: muted),
            ],
          ],
        ),
      ),
    );
  }
}

class DocEditorScreen extends ConsumerStatefulWidget {
  const DocEditorScreen({super.key, this.row, this.renew = false});
  final DocRow? row;
  final bool renew;
  @override
  ConsumerState<DocEditorScreen> createState() => _DocEditorScreenState();
}

class _DocEditorScreenState extends ConsumerState<DocEditorScreen> {
  final _form = GlobalKey<FormState>();
  late final _old = widget.row;
  late String _type = _old?.doc.type ?? 'passport';
  late String _country = _old?.doc.country ?? 'IN';
  late final _label = TextEditingController(
    text: widget.renew ? null : _old?.doc.label,
  );
  late final _holder = TextEditingController(text: _old?.browse.holder);
  late final _member = TextEditingController(text: _old?.browse.member);
  late final _authority = TextEditingController(text: _old?.browse.authority);
  final _number = TextEditingController();
  late final _issue = TextEditingController(
    text: widget.renew ? null : _old?.doc.issueDate,
  );
  late final _expiry = TextEditingController(
    text: widget.renew ? null : _old?.doc.expiryDate,
  );
  final _notes = TextEditingController();
  final _fields = <String, TextEditingController>{};
  late bool _lifetime = !widget.renew && (_old?.doc.lifetime ?? false);
  late Set<int> _reminders = {
    ...?_old?.doc.reminderDays,
    if (_old == null) ...[90, 30, 7],
  };
  bool _busy = false;
  String? _error;
  String? _scanNote;

  /// Loaded with the view password before editing an existing document.
  DocSecret? _secret;
  bool get _editing => _old != null && !widget.renew;
  bool get _secretsOpen => !_editing || _secret != null;

  @override
  void dispose() {
    for (final c in [
      _label,
      _holder,
      _member,
      _authority,
      _number,
      _issue,
      _expiry,
      _notes,
      ..._fields.values,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _field(String key, [String? initial]) =>
      _fields.putIfAbsent(key, () => TextEditingController(text: initial));

  Future<void> _loadSecrets() async {
    final s = await withViewPassword(
      context,
      'Enter your view password to edit the details of ${_old!.doc.label}.',
      (view) => ref.read(idDocsProvider.notifier).reveal(_old, view),
    );
    if (s == null || !mounted) return;
    setState(() {
      _secret = s;
      _number.text = s.number ?? '';
      _notes.text = s.notes ?? '';
      for (final e in s.secrets.entries) {
        _field('s:${e.key}').text = e.value;
      }
    });
  }

  Future<void> _scan(bool camera) async {
    setState(() {
      _scanNote = null;
      _error = null;
    });
    try {
      final text = await ref.read(idScannerProvider).scan(camera: camera);
      if (text == null || !mounted) return;
      final mrz = parseMrz(text);
      setState(() {
        if (mrz != null) {
          if (mrz.documentCode.startsWith('P')) _type = 'passport';
          if (mrz.documentCode.startsWith('V')) _type = 'visa';
          final country = countryFromMrz(mrz.issuingState);
          if (country != null) _country = country;
          final name = [
            mrz.givenNames,
            mrz.surname,
          ].where((s) => s.isNotEmpty).join(' ');
          if (name.isNotEmpty) _holder.text = name;
          _number.text = mrz.documentNumber;
          if (mrz.expiryDate != null) _expiry.text = mrz.expiryDate!;
          _lifetime = false;
          _scanNote = mrz.valid
              ? 'Read from the machine-readable zone. Check every field before saving.'
              : 'Some check digits did not match. Check the number and dates carefully.';
        } else {
          final dates = findDates(text)..sort();
          if (dates.isNotEmpty) {
            if (dates.length > 1) _issue.text = dates.first;
            _expiry.text = dates.last;
          }
          _scanNote = dates.isEmpty
              ? 'No dates or machine-readable zone found. Fill the fields in by hand.'
              : 'Dates filled in from the photo. Check them before saving.';
        }
      });
    } on Object {
      if (mounted) {
        setState(
          () =>
              _error = 'Could not read that photo. Fill the fields in by hand.',
        );
      }
    }
  }

  Future<void> _pickDate(TextEditingController c) async {
    final initial = DateTime.tryParse(c.text) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(1900),
      lastDate: DateTime(2100),
    );
    if (picked != null) {
      setState(() => c.text = picked.toIso8601String().substring(0, 10));
    }
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    final t = templateFor(_type, _country);
    String? opt(TextEditingController c) =>
        c.text.trim().isEmpty ? null : c.text.trim();
    final browse = DocBrowse(
      holder: opt(_holder),
      member: opt(_member),
      authority: opt(_authority),
      numberHint: _secretsOpen
          ? lastFour(_number.text)
          : _old?.browse.numberHint,
      info: {
        for (final f in t.fields)
          if (!f.secret &&
              opt(_field('i:${f.key}', _old?.browse.info[f.key])) != null)
            f.key: opt(_field('i:${f.key}'))!,
      },
    );
    final base = _secret ?? DocSecret();
    final secret = DocSecret.fromJson(base.toJson())
      ..number = opt(_number)
      ..notes = opt(_notes)
      ..secrets = {
        for (final f in t.fields)
          if (f.secret && opt(_field('s:${f.key}')) != null)
            f.key: opt(_field('s:${f.key}'))!,
      };
    final input = DocInput(
      type: _type,
      country: _country,
      label: opt(_label) ?? t.label,
      issueDate: opt(_issue),
      expiryDate: opt(_expiry),
      lifetime: _lifetime,
      reminderDays: (_reminders.toList()..sort((a, b) => b.compareTo(a))),
      browse: browse,
      secret: secret,
    );
    final docs = ref.read(idDocsProvider.notifier);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (!_secretsOpen) {
        await docs.updateMeta(_old!, input.meta(), browse: browse);
      } else {
        final done = await withViewPassword<bool>(
          context,
          'Enter your view password to save the document.',
          (view) async {
            if (widget.renew) {
              await docs.renew(view, _old!, input);
            } else if (_editing) {
              await docs.updateSecret(view, _old!, input);
            } else {
              await docs.create(view, input);
            }
            return true;
          },
        );
        if (done != true) return;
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
    final t = templateFor(_type, _country);
    final valid = numberLooksValid(t, _number.text);
    final countries = templateCountries;
    return VaultPage(
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            widget.renew
                ? 'Renewed document'
                : _editing
                ? 'Edit document'
                : 'Add document',
          ),
          actions: [
            TextButton(
              key: const Key('doc-save'),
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
              if (!_editing) ...[
                Wrap(
                  spacing: SarvixSpacing.sm,
                  children: [
                    OutlinedButton.icon(
                      key: const Key('doc-scan'),
                      icon: const Icon(Icons.photo_camera_outlined),
                      label: const Text('Scan with camera'),
                      onPressed: () => _scan(true),
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.image_outlined),
                      label: const Text('From a photo'),
                      onPressed: () => _scan(false),
                    ),
                  ],
                ),
                Text(
                  'Read on this phone. The photo is not kept.',
                  style: TextStyle(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                    fontSize: 12,
                  ),
                ),
                if (_scanNote != null)
                  Padding(
                    padding: const EdgeInsets.only(top: SarvixSpacing.sm),
                    child: Text(_scanNote!, key: const Key('scan-note')),
                  ),
                gap,
              ],
              DropdownButtonFormField<String>(
                key: ValueKey('type-$_type'),
                initialValue: _type,
                decoration: const InputDecoration(labelText: 'Document'),
                items: [
                  for (final ty in idTypes)
                    DropdownMenuItem(value: ty, child: Text(typeLabel(ty))),
                ],
                onChanged: (v) => setState(() => _type = v ?? _type),
              ),
              gap,
              DropdownButtonFormField<String>(
                key: ValueKey('country-$_country'),
                initialValue: countries.any((c) => c.code == _country)
                    ? _country
                    : null,
                decoration: const InputDecoration(labelText: 'Issuing country'),
                items: [
                  for (final c in countries)
                    DropdownMenuItem(value: c.code, child: Text(c.name)),
                ],
                onChanged: (v) => setState(() => _country = v ?? _country),
              ),
              gap,
              TextFormField(
                controller: _label,
                decoration: InputDecoration(
                  labelText: 'Label',
                  hintText: t.label,
                  helperText: 'Shown in lists and the Calendar. No numbers.',
                ),
              ),
              gap,
              TextFormField(
                key: const Key('doc-holder'),
                controller: _holder,
                decoration: const InputDecoration(
                  labelText: 'Name on document',
                ),
              ),
              gap,
              TextFormField(
                controller: _member,
                decoration: const InputDecoration(
                  labelText: 'Family member',
                  hintText: 'Leave empty if it is yours',
                ),
              ),
              gap,
              TextFormField(
                controller: _authority,
                decoration: const InputDecoration(labelText: 'Issued by'),
              ),
              gap,
              if (_secretsOpen)
                TextFormField(
                  key: const Key('doc-number'),
                  controller: _number,
                  autocorrect: false,
                  decoration: InputDecoration(
                    labelText: t.number,
                    helperText: valid == false
                        ? 'This does not look like a ${t.number}. Check it.'
                        : null,
                  ),
                  onChanged: (_) => setState(() {}),
                )
              else
                OutlinedButton.icon(
                  key: const Key('doc-edit-secrets'),
                  icon: const Icon(Icons.lock_open),
                  label: Text('Edit ${t.number} and protected details'),
                  onPressed: _loadSecrets,
                ),
              gap,
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _issue,
                      readOnly: true,
                      decoration: const InputDecoration(labelText: 'Issued on'),
                      onTap: () => _pickDate(_issue),
                    ),
                  ),
                  const SizedBox(width: SarvixSpacing.md),
                  Expanded(
                    child: TextFormField(
                      key: const Key('doc-expiry'),
                      controller: _expiry,
                      enabled: !_lifetime,
                      readOnly: true,
                      decoration: const InputDecoration(
                        labelText: 'Expires on',
                      ),
                      onTap: () => _pickDate(_expiry),
                      validator: (v) =>
                          !_lifetime && t.expires && (v ?? '').isEmpty
                          ? 'Add the expiry date, or mark it as no expiry'
                          : null,
                    ),
                  ),
                ],
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Does not expire'),
                value: _lifetime,
                onChanged: (v) => setState(() => _lifetime = v),
              ),
              if (!_lifetime) ...[
                const Text('Remind me before it expires'),
                Wrap(
                  spacing: SarvixSpacing.sm,
                  children: [
                    for (final d in idReminderDays)
                      FilterChip(
                        label: Text(d == 1 ? '1 day' : '$d days'),
                        selected: _reminders.contains(d),
                        onSelected: (on) => setState(
                          () => _reminders = on
                              ? {..._reminders, d}
                              : ({..._reminders}..remove(d)),
                        ),
                      ),
                  ],
                ),
                gap,
              ],
              for (final f in t.fields)
                if (!f.secret) ...[
                  TextFormField(
                    controller: _field('i:${f.key}', _old?.browse.info[f.key]),
                    decoration: InputDecoration(labelText: f.label),
                  ),
                  gap,
                ] else if (_secretsOpen) ...[
                  TextFormField(
                    controller: _field('s:${f.key}'),
                    decoration: InputDecoration(
                      labelText: '${f.label} (protected)',
                    ),
                  ),
                  gap,
                ],
              if (_secretsOpen)
                TextFormField(
                  controller: _notes,
                  maxLines: 4,
                  decoration: const InputDecoration(
                    labelText: 'Notes (protected)',
                  ),
                ),
              if (widget.renew)
                Padding(
                  padding: const EdgeInsets.only(top: SarvixSpacing.lg),
                  child: Text(
                    'The old document is kept as history; its reminders stop.',
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
