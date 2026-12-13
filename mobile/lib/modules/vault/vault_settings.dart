import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme/tokens.g.dart';
import '../../widgets/form_widgets.dart';
import 'item_screens.dart';
import 'session.dart';
import 'vault_gate.dart';

const _autoLockChoices = [1, 5, 15, 30, 60];
const _clipboardChoices = [15, 30, 60, 90];

class VaultSettingsScreen extends ConsumerStatefulWidget {
  const VaultSettingsScreen({super.key});
  @override
  ConsumerState<VaultSettingsScreen> createState() =>
      _VaultSettingsScreenState();
}

class _VaultSettingsScreenState extends ConsumerState<VaultSettingsScreen> {
  ({String id, String kind})? _quick;
  bool _biometrics = false;
  String? _error;
  String? _notice;

  VaultSession get _session => ref.read(vaultSessionProvider.notifier);

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final q = await _session.quickUnlock();
    final b = await ref.read(biometricGateProvider).available();
    if (mounted) {
      setState(() {
        _quick = q;
        _biometrics = b;
      });
    }
  }

  Future<void> _act(Future<void> Function() fn, [String? done]) async {
    setState(() {
      _error = null;
      _notice = null;
    });
    try {
      await fn();
      if (mounted) setState(() => _notice = done);
    } on Object catch (e) {
      if (mounted) setState(() => _error = vaultError(e));
    }
    await _load();
  }

  Future<void> _enable(String kind) async {
    final result = await showDialog<({String master, String? pin})>(
      context: context,
      builder: (_) => _QuickUnlockDialog(kind: kind),
    );
    if (result == null) return;
    if (kind == 'biometric' &&
        !await ref
            .read(biometricGateProvider)
            .confirm('Turn on quick unlock')) {
      return;
    }
    await _act(
      () => _session.enableQuickUnlock(
        kind: kind,
        master: result.master,
        pin: result.pin,
        label: kind == 'pin' ? 'Phone PIN' : 'Phone biometrics',
      ),
      'Quick unlock is on for this device.',
    );
  }

  @override
  Widget build(BuildContext context) {
    final settings =
        ref.watch(vaultSessionProvider).status?.settings ?? _session.settings;
    final theme = Theme.of(context);
    return VaultPage(
      child: Scaffold(
        appBar: AppBar(title: const Text('Vault settings')),
        body: ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            if (_error != null) ErrorBanner(_error!),
            if (_notice != null)
              Padding(
                padding: const EdgeInsets.only(bottom: SarvixSpacing.md),
                child: Text(_notice!),
              ),
            Text('Quick unlock', style: theme.textTheme.titleMedium),
            const SizedBox(height: SarvixSpacing.sm),
            const Text(
              'Open the Vault on this device with your fingerprint, face or a PIN. '
              'Showing or copying a secret still needs your view password.',
            ),
            gap,
            if (_quick != null) ...[
              Text(
                _quick!.kind == 'pin' ? 'On: PIN' : 'On: fingerprint or face',
              ),
              TextButton(
                key: const Key('quick-off'),
                onPressed: () => _act(
                  _session.disableQuickUnlock,
                  'Quick unlock is off for this device.',
                ),
                child: const Text('Turn off on this device'),
              ),
            ] else
              Wrap(
                spacing: SarvixSpacing.sm,
                children: [
                  if (_biometrics)
                    OutlinedButton.icon(
                      key: const Key('quick-biometric'),
                      icon: const Icon(Icons.fingerprint),
                      label: const Text('Use biometrics'),
                      onPressed: () => _enable('biometric'),
                    ),
                  OutlinedButton.icon(
                    key: const Key('quick-pin'),
                    icon: const Icon(Icons.pin_outlined),
                    label: const Text('Use a PIN'),
                    onPressed: () => _enable('pin'),
                  ),
                ],
              ),
            const Divider(height: SarvixSpacing.xl * 2),
            DropdownButtonFormField<int>(
              initialValue: _autoLockChoices.contains(settings.autoLockMinutes)
                  ? settings.autoLockMinutes
                  : null,
              decoration: const InputDecoration(
                labelText: 'Lock after inactivity',
              ),
              items: [
                for (final m in _autoLockChoices)
                  DropdownMenuItem(value: m, child: Text('$m min')),
              ],
              onChanged: (v) =>
                  _act(() => _session.updateSettings({'autoLockMinutes': v})),
            ),
            gap,
            DropdownButtonFormField<int>(
              initialValue:
                  _clipboardChoices.contains(settings.clipboardSeconds)
                  ? settings.clipboardSeconds
                  : null,
              decoration: const InputDecoration(
                labelText: 'Clear copied secrets after',
              ),
              items: [
                for (final s in _clipboardChoices)
                  DropdownMenuItem(value: s, child: Text('$s seconds')),
              ],
              onChanged: (v) =>
                  _act(() => _session.updateSettings({'clipboardSeconds': v})),
            ),
            const Divider(height: SarvixSpacing.xl * 2),
            Text(
              'Importing from another password manager, backups, the security check '
              'and changing your passwords are on the web, in Vault settings.',
              style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuickUnlockDialog extends StatefulWidget {
  const _QuickUnlockDialog({required this.kind});
  final String kind;
  @override
  State<_QuickUnlockDialog> createState() => _QuickUnlockDialogState();
}

class _QuickUnlockDialogState extends State<_QuickUnlockDialog> {
  final _form = GlobalKey<FormState>();
  final _master = TextEditingController();
  final _pin = TextEditingController();

  @override
  void dispose() {
    _master.dispose();
    _pin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.kind == 'pin' ? 'Set a Vault PIN' : 'Use biometrics'),
    content: Form(
      key: _form,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextFormField(
            key: const Key('quick-master'),
            controller: _master,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Master password'),
            validator: requiredField,
          ),
          if (widget.kind == 'pin') ...[
            gap,
            TextFormField(
              key: const Key('quick-pin-value'),
              controller: _pin,
              obscureText: true,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'PIN (6 or more digits)',
                helperText: '5 wrong tries turn PIN unlock off',
              ),
              validator: (v) => RegExp(r'^\d{6,}$').hasMatch(v ?? '')
                  ? null
                  : 'Use at least 6 digits',
            ),
          ],
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: const Text('Cancel'),
      ),
      FilledButton(
        key: const Key('quick-confirm'),
        onPressed: () {
          if (_form.currentState!.validate()) {
            Navigator.of(context).pop((
              master: _master.text,
              pin: widget.kind == 'pin' ? _pin.text : null,
            ));
          }
        },
        child: const Text('Turn on'),
      ),
    ],
  );
}
