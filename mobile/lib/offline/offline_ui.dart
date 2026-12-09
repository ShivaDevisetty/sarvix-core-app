import 'dart:async';
import 'dart:convert';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../modules/calendar/device_calendar_sync.dart';
import '../modules/productivity/format.dart';
import '../theme/tokens.g.dart';
import 'offline_bundle.dart';
import 'offline_engine.dart';

/// Fires when the network may have come back. Overridden in tests.
final connectivityChangesProvider = Provider<Stream<void>>((ref) {
  try {
    return Connectivity().onConnectivityChanged
        .where((r) => !r.contains(ConnectivityResult.none))
        .map((_) {})
        .handleError((Object _) {});
  } on Object {
    return const Stream.empty();
  }
});

/// Keeps the offline copy fresh while the app is open: syncs on start, when
/// the network returns, when the app comes back to the front and every few
/// minutes, and fetches the offline bundle at most every six hours.
class OfflineSync extends ConsumerStatefulWidget {
  const OfflineSync({required this.child, super.key});
  final Widget child;

  @override
  ConsumerState<OfflineSync> createState() => _OfflineSyncState();
}

class _OfflineSyncState extends ConsumerState<OfflineSync>
    with WidgetsBindingObserver {
  StreamSubscription<void>? _net;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    if (ref.read(sarvixApiProvider).offline == null) return;
    WidgetsBinding.instance.addObserver(this);
    _net = ref.read(connectivityChangesProvider).listen((_) => _sync());
    _timer = Timer.periodic(const Duration(minutes: 5), (_) => _sync());
    WidgetsBinding.instance.addPostFrameCallback((_) => _start());
  }

  Future<void> _start() async {
    final api = ref.read(sarvixApiProvider);
    final engine = api.offline!;
    await engine.refreshStatus();
    await _sync();
    final last = await engine.prewarmedAt();
    if (!mounted) return;
    if (engine.status.value.online &&
        (last == null ||
            DateTime.now().toUtc().difference(last) >
                const Duration(hours: 6))) {
      await prewarmApp(ref);
    }
  }

  DateTime? _deviceSyncedAt;

  Future<void> _sync() async {
    if (!mounted) return;
    try {
      await ref.read(sarvixApiProvider).syncNow();
    } on Object {
      // Reported through the status; tried again later.
    }
    // The phone's calendars, when turned on: at most every 15 minutes.
    final device = mounted ? ref.read(deviceCalendarSyncProvider) : null;
    final online =
        ref.read(sarvixApiProvider).offline?.status.value.online ?? true;
    if (device == null || !online) return;
    if (_deviceSyncedAt != null &&
        DateTime.now().difference(_deviceSyncedAt!) <
            const Duration(minutes: 15)) {
      return;
    }
    _deviceSyncedAt = DateTime.now();
    try {
      await device.sync();
    } on Object {
      // Tried again later; Calendar › Sync shows errors when run by hand.
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _sync();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _net?.cancel();
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      const OfflineBanner(),
      Expanded(child: widget.child),
    ],
  );
}

/// One line at the top of the app while offline or when a change needs a
/// decision.
class OfflineBanner extends ConsumerWidget {
  const OfflineBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final engine = ref.watch(sarvixApiProvider).offline;
    if (engine == null) return const SizedBox.shrink();
    return ValueListenableBuilder<OfflineStatus>(
      valueListenable: engine.status,
      builder: (context, s, _) {
        final theme = Theme.of(context);
        final String? text;
        if (!s.online) {
          text = s.pending == 0
              ? 'Offline · showing saved data'
              : 'Offline · ${_changes(s.pending)} waiting to sync';
        } else if (s.conflicts > 0) {
          text =
              '${_changes(s.conflicts)} need${s.conflicts == 1 ? 's' : ''} your choice';
        } else {
          text = null;
        }
        if (text == null) return const SizedBox.shrink();
        return Material(
          key: const Key('offline-banner'),
          color: s.online
              ? theme.colorScheme.tertiaryContainer
              : theme.colorScheme.surfaceContainerHighest,
          child: InkWell(
            onTap: () => Navigator.of(
              context,
            ).push(MaterialPageRoute<void>(builder: (_) => const SyncScreen())),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: SarvixSpacing.lg,
                vertical: SarvixSpacing.sm,
              ),
              child: Row(
                children: [
                  Icon(
                    s.online ? Icons.sync_problem : Icons.cloud_off_outlined,
                    size: 18,
                  ),
                  const SizedBox(width: SarvixSpacing.sm),
                  Expanded(child: Text(text)),
                  const Icon(Icons.chevron_right, size: 18),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

String _changes(int n) => n == 1 ? '1 change' : '$n changes';

/// Settings › Sync and offline.
class SyncScreen extends ConsumerStatefulWidget {
  const SyncScreen({super.key});

  @override
  ConsumerState<SyncScreen> createState() => _SyncScreenState();
}

class _SyncScreenState extends ConsumerState<SyncScreen> {
  List<PendingOp> _pending = const [];
  List<SyncConflict> _conflicts = const [];
  Map<String, int> _saved = const {};
  int _bytes = 0;
  bool _busy = false;
  String? _message;

  OfflineEngine? get _engine => ref.read(sarvixApiProvider).offline;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final e = _engine;
    if (e == null) return;
    final pending = await e.pending();
    final conflicts = await e.conflicts();
    final saved = await e.savedByModule();
    final bytes = await e.store.size();
    await e.refreshStatus();
    if (!mounted) return;
    setState(() {
      _pending = pending;
      _conflicts = conflicts;
      _saved = saved;
      _bytes = bytes;
    });
  }

  Future<void> _syncNow() async {
    setState(() {
      _busy = true;
      _message = null;
    });
    final report = await ref.read(sarvixApiProvider).syncNow();
    if (!mounted) return;
    setState(() {
      _busy = false;
      _message = report.offline
          ? "Couldn't reach Sarvix. Changes stay on this device until you're back online."
          : report.conflicts > 0
          ? '${_changes(report.conflicts)} need${report.conflicts == 1 ? 's' : ''} your choice.'
          : 'Up to date.';
    });
    await _load();
  }

  Future<void> _clear() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Clear offline data?'),
        content: const Text(
          'Saved copies are removed from this device. Changes that are still '
          'waiting to sync are kept. Data is saved again as you use the app.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Clear'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await _engine?.clear();
    await _load();
  }

  Future<void> _settle(SyncConflict c) async {
    final choice = await showModalBottomSheet<ConflictChoice>(
      context: context,
      isScrollControlled: true,
      builder: (_) => ConflictSheet(conflict: c),
    );
    if (choice == null) return;
    await ref.read(sarvixApiProvider).resolveConflict(c, choice);
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final engine = _engine;
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Sync and offline')),
      body: engine == null
          ? const Center(child: Text('Offline use is not available here.'))
          : ValueListenableBuilder<OfflineStatus>(
              valueListenable: engine.status,
              builder: (context, s, _) => ListView(
                padding: const EdgeInsets.all(SarvixSpacing.lg),
                children: [
                  Card(
                    child: Column(
                      children: [
                        ListTile(
                          leading: Icon(
                            s.online
                                ? Icons.cloud_done_outlined
                                : Icons.cloud_off_outlined,
                          ),
                          title: Text(s.online ? 'Online' : 'Offline'),
                          subtitle: Text(
                            s.lastSync == null
                                ? 'Not synced yet on this device'
                                : 'Last synced ${friendlyDate(ymd(s.lastSync!))} at ${_two(s.lastSync!.hour)}:${_two(s.lastSync!.minute)}',
                          ),
                          trailing: FilledButton.tonal(
                            key: const Key('sync-now'),
                            onPressed: _busy || s.syncing ? null : _syncNow,
                            child: Text(
                              _busy || s.syncing ? 'Syncing…' : 'Sync now',
                            ),
                          ),
                        ),
                        if (_message != null)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(
                              SarvixSpacing.lg,
                              0,
                              SarvixSpacing.lg,
                              SarvixSpacing.md,
                            ),
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: Text(
                                _message!,
                                key: const Key('sync-message'),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (_conflicts.isNotEmpty) ...[
                    const SizedBox(height: SarvixSpacing.lg),
                    Text(
                      'Needs your choice',
                      style: theme.textTheme.titleMedium,
                    ),
                    Card(
                      child: Column(
                        children: [
                          for (final c in _conflicts)
                            ListTile(
                              key: Key('conflict-${c.id}'),
                              leading: const Icon(Icons.call_split),
                              title: Text(c.op.describe),
                              subtitle: Text(switch (c.kind) {
                                ConflictKind.changed =>
                                  'Changed on another device too',
                                ConflictKind.deletedElsewhere =>
                                  'Deleted on another device',
                                ConflictKind.rejected => c.message,
                              }),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () => _settle(c),
                            ),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: SarvixSpacing.lg),
                  Text(
                    _pending.isEmpty
                        ? 'No changes waiting'
                        : '${_changes(_pending.length)} waiting to sync',
                    style: theme.textTheme.titleMedium,
                  ),
                  if (_pending.isNotEmpty)
                    Card(
                      child: Column(
                        children: [
                          for (final op in _pending)
                            ListTile(
                              dense: true,
                              leading: const Icon(Icons.schedule),
                              title: Text(op.describe),
                              subtitle: Text(moduleLabel(op.module)),
                            ),
                        ],
                      ),
                    ),
                  const SizedBox(height: SarvixSpacing.lg),
                  Text(
                    'Saved on this device',
                    style: theme.textTheme.titleMedium,
                  ),
                  Card(
                    child: Column(
                      children: [
                        for (final e in _saved.entries)
                          ListTile(
                            dense: true,
                            title: Text(moduleLabel(e.key)),
                            trailing: Text(
                              '${e.value} ${e.value == 1 ? 'view' : 'views'}',
                            ),
                          ),
                        ListTile(
                          title: const Text('Space used'),
                          trailing: Text(_size(_bytes)),
                        ),
                        ListTile(
                          key: const Key('clear-offline'),
                          leading: const Icon(Icons.delete_sweep_outlined),
                          title: const Text('Clear offline data'),
                          subtitle: const Text('Waiting changes are kept'),
                          onTap: _clear,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: SarvixSpacing.lg),
                  Card(
                    child: SwitchListTile(
                      key: const Key('vault-offline'),
                      value: s.vaultOffline,
                      onChanged: (on) async {
                        await engine.setVaultOffline(on);
                        await _load();
                      },
                      title: const Text('Open the Vault offline'),
                      subtitle: const Text(
                        'Keeps the Vault\'s locked keys on this device so you can unlock it '
                        'with your master password without a connection. Secrets you have '
                        'opened once stay readable offline with the view password. Nothing '
                        'is stored unencrypted. After 5 wrong offline tries, unlocking '
                        'needs a connection.',
                      ),
                    ),
                  ),
                  const SizedBox(height: SarvixSpacing.lg),
                  Text(
                    'Everything saved for offline use is encrypted on this device and '
                    'removed when you sign out. While offline, breach checks, food search, '
                    'uploads and other outside services are unavailable.',
                    style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
                  ),
                ],
              ),
            ),
    );
  }
}

String _two(int n) => n.toString().padLeft(2, '0');

String _size(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(0)} KB';
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

/// Shows both versions of a record and lets the person choose.
class ConflictSheet extends StatelessWidget {
  const ConflictSheet({required this.conflict, super.key});
  final SyncConflict conflict;

  static const _hidden = {
    'id',
    'createdAt',
    'updatedAt',
    'version',
    'userId',
    'deletedAt',
    'authView',
    '_local',
  };

  @override
  Widget build(BuildContext context) {
    final c = conflict;
    final theme = Theme.of(context);
    final mine = (c.op.body is Map)
        ? (c.op.body! as Map).cast<String, Object?>()
        : const <String, Object?>{};
    final theirs = c.theirs ?? const <String, Object?>{};
    final fields = [
      for (final k in mine.keys)
        if (!_hidden.contains(k)) k,
    ];
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(c.op.describe, style: theme.textTheme.titleLarge),
            const SizedBox(height: SarvixSpacing.sm),
            Text(switch (c.kind) {
              ConflictKind.changed => 'This was also changed on another device while this one was offline.',
              ConflictKind.deletedElsewhere =>
                'This was deleted on another device.',
              ConflictKind.rejected => c.message,
            }),
            if (c.op.module == 'travel' ||
                c.op.module == 'vault' ||
                c.op.module == 'ids')
              Padding(
                padding: const EdgeInsets.only(top: SarvixSpacing.sm),
                child: Text(
                  'Money and secrets are never merged automatically.',
                  style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
                ),
              ),
            const SizedBox(height: SarvixSpacing.md),
            if (fields.isNotEmpty)
              Flexible(
                child: SingleChildScrollView(
                  child: Table(
                    columnWidths: const {0: IntrinsicColumnWidth()},
                    children: [
                      TableRow(
                        children: [
                          const SizedBox.shrink(),
                          _cell('This device', theme, bold: true),
                          _cell('Other device', theme, bold: true),
                        ],
                      ),
                      for (final f in fields)
                        TableRow(
                          children: [
                            _cell(f, theme),
                            _cell(_show(mine[f]), theme),
                            _cell(
                              c.theirs == null ? '—' : _show(theirs[f]),
                              theme,
                            ),
                          ],
                        ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: SarvixSpacing.lg),
            if (c.kind != ConflictKind.rejected)
              FilledButton(
                key: const Key('keep-mine'),
                onPressed: () =>
                    Navigator.pop(context, ConflictChoice.keepMine),
                child: Text(
                  c.kind == ConflictKind.deletedElsewhere
                      ? 'Restore my version'
                      : 'Keep this device\'s version',
                ),
              ),
            if (OfflineEngine.canKeepBoth(c) && c.kind == ConflictKind.changed)
              OutlinedButton(
                key: const Key('keep-both'),
                onPressed: () =>
                    Navigator.pop(context, ConflictChoice.keepBoth),
                child: const Text('Keep both'),
              ),
            TextButton(
              key: const Key('keep-theirs'),
              onPressed: () =>
                  Navigator.pop(context, ConflictChoice.keepTheirs),
              child: Text(
                c.kind == ConflictKind.changed
                    ? 'Keep the other version'
                    : 'Discard my change',
              ),
            ),
          ],
        ),
      ),
    );
  }

  static Widget _cell(String text, ThemeData theme, {bool bold = false}) =>
      Padding(
        padding: const EdgeInsets.all(SarvixSpacing.xs),
        child: Text(
          text,
          maxLines: 4,
          overflow: TextOverflow.ellipsis,
          style: bold ? theme.textTheme.labelLarge : theme.textTheme.bodyMedium,
        ),
      );

  static String _show(Object? v) => switch (v) {
    null => '—',
    String s => s.isEmpty ? '—' : s,
    num n => '$n',
    bool b => b ? 'Yes' : 'No',
    _ => jsonEncode(v),
  };
}
