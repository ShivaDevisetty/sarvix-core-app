import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/form_widgets.dart';
import 'crypto.dart';
import 'session.dart';
import 'strength.dart';

/// Plain words for the errors Vault screens show.
String vaultError(Object e) {
  if (e is ApiException) {
    return switch (e.code) {
      'wrong_master_password' => 'That is not your master password.',
      'wrong_view_password' => 'That is not your view password.',
      'wrong_recovery_key' => 'That recovery key does not match this Vault.',
      'wrong_pin' => 'That PIN is not right.',
      'device_revoked' => 'Quick unlock was turned off for this device. Use your master password.',
      'vault_locked' =>
        'Too many wrong tries. Wait a few minutes and try again.',
      'version_conflict' =>
        'This changed on another device. Close it and open it again.',
      _ => e.message,
    };
  }
  if (e is VaultCryptoException) return e.message;
  if (e is ArgumentError) return '${e.message}';
  return 'Something went wrong. Try again.';
}

/// Blocks screenshots on Android and hides the content behind a cover while
/// the app is in the app switcher, for as long as [child] is on screen.
class SecureScreen extends StatefulWidget {
  const SecureScreen({super.key, required this.child});
  final Widget child;

  static const channel = MethodChannel('sarvix/secure_screen');

  @override
  State<SecureScreen> createState() => _SecureScreenState();
}

class _SecureScreenState extends State<SecureScreen>
    with WidgetsBindingObserver {
  bool _covered = false;

  Future<void> _set(bool on) async {
    try {
      await SecureScreen.channel.invokeMethod<void>('set', on);
    } on Object {
      // not on Android, or running in tests
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_set(true));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_set(false));
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    setState(() => _covered = state != AppLifecycleState.resumed);
  }

  @override
  Widget build(BuildContext context) => Stack(
    children: [
      widget.child,
      if (_covered)
        Positioned.fill(
          child: ColoredBox(
            color: Theme.of(context).colorScheme.surface,
            child: const Center(child: Icon(Icons.lock_outline, size: 48)),
          ),
        ),
    ],
  );
}

/// Shows setup or unlock until the Vault is open, then [child]. The session
/// locks when the app is hidden and after the auto-lock time.
class VaultGate extends ConsumerStatefulWidget {
  const VaultGate({super.key, required this.module, required this.child});
  final String module;
  final Widget child;

  @override
  ConsumerState<VaultGate> createState() => _VaultGateState();
}

class _VaultGateState extends ConsumerState<VaultGate> {
  String? _error;
  bool _loading = true;
  String? _recoveryKey;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    try {
      await ref.read(vaultSessionProvider.notifier).refresh();
      if (mounted) setState(() => _error = null);
    } on Object catch (e) {
      if (mounted) setState(() => _error = vaultError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(vaultSessionProvider);
    final session = ref.read(vaultSessionProvider.notifier);
    final Widget body;
    if (_recoveryKey != null) {
      body = RecoveryKit(
        recoveryKey: _recoveryKey!,
        onDone: () => setState(() => _recoveryKey = null),
      );
    } else if (state.unlocked) {
      body = Listener(
        behavior: HitTestBehavior.translucent,
        onPointerDown: (_) => session.touch(),
        child: widget.child,
      );
    } else if (_loading) {
      body = const Center(child: CircularProgressIndicator());
    } else if (state.status == null) {
      body = Center(
        child: Padding(
          padding: const EdgeInsets.all(SarvixSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(_error ?? 'Could not load the Vault.'),
              gap,
              FilledButton(onPressed: _load, child: const Text('Try again')),
            ],
          ),
        ),
      );
    } else if (!state.status!.exists) {
      body = VaultSetup(
        module: widget.module,
        onCreated: (key) => setState(() => _recoveryKey = key),
      );
    } else {
      body = VaultUnlock(module: widget.module);
    }
    return SecureScreen(child: body);
  }
}

class _PasswordField extends StatefulWidget {
  const _PasswordField({
    required this.fieldKey,
    required this.label,
    required this.controller,
    this.validator,
    this.onChanged,
    this.onSubmitted,
    this.autofocus = false,
  });
  final Key fieldKey;
  final String label;
  final TextEditingController controller;
  final FormFieldValidator<String>? validator;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final bool autofocus;

  @override
  State<_PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<_PasswordField> {
  bool _show = false;
  @override
  Widget build(BuildContext context) => TextFormField(
    key: widget.fieldKey,
    controller: widget.controller,
    obscureText: !_show,
    autocorrect: false,
    enableSuggestions: false,
    autofocus: widget.autofocus,
    decoration: InputDecoration(
      labelText: widget.label,
      suffixIcon: IconButton(
        tooltip: _show ? 'Hide' : 'Show',
        icon: Icon(_show ? Icons.visibility_off : Icons.visibility),
        onPressed: () => setState(() => _show = !_show),
      ),
    ),
    validator: widget.validator,
    onChanged: widget.onChanged,
    onFieldSubmitted: widget.onSubmitted,
  );
}

class StrengthMeter extends StatelessWidget {
  const StrengthMeter(this.password, {super.key});
  final String password;

  @override
  Widget build(BuildContext context) {
    if (password.isEmpty) return const SizedBox.shrink();
    final s = estimateStrength(password);
    final colors = Theme.of(context).colorScheme;
    final color = s.score < 2
        ? colors.error
        : s.score < 3
        ? Colors.orange
        : Colors.green;
    return Padding(
      padding: const EdgeInsets.only(top: SarvixSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          LinearProgressIndicator(value: (s.score + 1) / 5, color: color),
          const SizedBox(height: 4),
          Text(
            [s.label, ...s.warnings.take(1)].join(' · '),
            style: TextStyle(color: colors.onSurfaceVariant, fontSize: 12),
          ),
        ],
      ),
    );
  }
}

String? _newVaultPassword(String? v) {
  if (v == null || v.length < 12) return 'Use at least 12 characters';
  if (estimateStrength(v).score < 2) return 'Choose a stronger password';
  return null;
}

class VaultSetup extends ConsumerStatefulWidget {
  const VaultSetup({super.key, required this.module, required this.onCreated});
  final String module;
  final ValueChanged<String> onCreated;

  @override
  ConsumerState<VaultSetup> createState() => _VaultSetupState();
}

class _VaultSetupState extends ConsumerState<VaultSetup> {
  final _form = GlobalKey<FormState>();
  final _master = TextEditingController();
  final _master2 = TextEditingController();
  final _view = TextEditingController();
  final _view2 = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_master, _master2, _view, _view2]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final key = await ref
          .read(vaultSessionProvider.notifier)
          .setup(_master.text, _view.text);
      widget.onCreated(key);
    } on Object catch (e) {
      setState(() => _error = vaultError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Form(
      key: _form,
      child: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.xl),
        children: [
          Text('Set up your Vault', style: theme.textTheme.headlineSmall),
          const SizedBox(height: SarvixSpacing.sm),
          Text(
            '${widget.module == 'Vault' ? 'The Vault' : widget.module} is '
            'encrypted on your device. Choose two passwords: the master '
            'password opens the Vault; the view password shows or copies a '
            'secret. Sarvix cannot reset them for you.',
          ),
          gap,
          if (_error != null) ErrorBanner(_error!),
          _PasswordField(
            fieldKey: const Key('vault-master'),
            label: 'Master password',
            controller: _master,
            validator: _newVaultPassword,
            onChanged: (_) => setState(() {}),
          ),
          StrengthMeter(_master.text),
          gap,
          _PasswordField(
            fieldKey: const Key('vault-master-2'),
            label: 'Master password again',
            controller: _master2,
            validator: (v) =>
                v == _master.text ? null : 'The passwords do not match',
          ),
          gap,
          _PasswordField(
            fieldKey: const Key('vault-view'),
            label: 'View password',
            controller: _view,
            validator: (v) => v == _master.text
                ? 'Use a different password from the master password'
                : _newVaultPassword(v),
            onChanged: (_) => setState(() {}),
          ),
          StrengthMeter(_view.text),
          gap,
          _PasswordField(
            fieldKey: const Key('vault-view-2'),
            label: 'View password again',
            controller: _view2,
            validator: (v) =>
                v == _view.text ? null : 'The passwords do not match',
          ),
          gap,
          FilledButton(
            key: const Key('vault-create'),
            onPressed: _busy ? null : _submit,
            child: Text(_busy ? 'Creating…' : 'Create Vault'),
          ),
        ],
      ),
    );
  }
}

/// Shows the recovery key once and asks the person to confirm they saved it.
class RecoveryKit extends ConsumerStatefulWidget {
  const RecoveryKit({
    super.key,
    required this.recoveryKey,
    required this.onDone,
  });
  final String recoveryKey;
  final VoidCallback onDone;

  @override
  ConsumerState<RecoveryKit> createState() => _RecoveryKitState();
}

class _RecoveryKitState extends ConsumerState<RecoveryKit> {
  bool _saved = false;
  bool _busy = false;
  String? _error;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      children: [
        Text('Save your recovery key', style: theme.textTheme.headlineSmall),
        const SizedBox(height: SarvixSpacing.sm),
        const Text(
          'If you forget both passwords, this key is the only way back into '
          'your Vault. Write it down or store it somewhere safe and offline. '
          'It is shown only now.',
        ),
        gap,
        if (_error != null) ErrorBanner(_error!),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(SarvixSpacing.lg),
            child: SelectableText(
              widget.recoveryKey,
              key: const Key('recovery-key'),
              style: const TextStyle(fontFamily: 'monospace', fontSize: 16),
            ),
          ),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            icon: const Icon(Icons.copy),
            label: const Text('Copy'),
            onPressed: () => ref
                .read(vaultSessionProvider.notifier)
                .copySecret(widget.recoveryKey),
          ),
        ),
        CheckboxListTile(
          key: const Key('recovery-saved'),
          value: _saved,
          contentPadding: EdgeInsets.zero,
          title: const Text('I have saved my recovery key'),
          onChanged: (v) => setState(() => _saved = v ?? false),
        ),
        gap,
        FilledButton(
          key: const Key('recovery-done'),
          onPressed: !_saved || _busy
              ? null
              : () async {
                  setState(() => _busy = true);
                  try {
                    await ref
                        .read(vaultSessionProvider.notifier)
                        .confirmRecoverySaved();
                    widget.onDone();
                  } on Object catch (e) {
                    setState(() {
                      _error = vaultError(e);
                      _busy = false;
                    });
                  }
                },
          child: const Text('Continue'),
        ),
      ],
    );
  }
}

class VaultUnlock extends ConsumerStatefulWidget {
  const VaultUnlock({super.key, required this.module});
  final String module;

  @override
  ConsumerState<VaultUnlock> createState() => _VaultUnlockState();
}

class _VaultUnlockState extends ConsumerState<VaultUnlock> {
  final _master = TextEditingController();
  final _pin = TextEditingController();
  bool _busy = false;
  String? _error;
  ({String id, String kind})? _quick;

  VaultSession get _session => ref.read(vaultSessionProvider.notifier);

  @override
  void initState() {
    super.initState();
    unawaited(_loadQuick());
  }

  Future<void> _loadQuick() async {
    final q = await _session.quickUnlock();
    if (!mounted) return;
    setState(() => _quick = q);
    if (q?.kind == 'biometric') unawaited(_run(_session.unlockWithDevice));
  }

  @override
  void dispose() {
    _master.dispose();
    _pin.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() fn) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await fn();
    } on Object catch (e) {
      if (e is ApiException && e.code == 'device_revoked') {
        await ref.read(deviceKeyStoreProvider).clear();
        if (mounted) setState(() => _quick = null);
      }
      if (mounted) setState(() => _error = vaultError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lockedUntil = ref.watch(vaultSessionProvider).status?.lockedUntil;
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      children: [
        Text(
          'Unlock ${widget.module == 'Vault' ? 'your Vault' : widget.module}',
          style: theme.textTheme.headlineSmall,
        ),
        gap,
        if (lockedUntil != null && lockedUntil.isAfter(DateTime.now()))
          const ErrorBanner(
            'Too many wrong tries. Wait a few minutes and try again.',
          ),
        if (_error != null) ErrorBanner(_error!),
        if (_quick?.kind == 'pin') ...[
          TextField(
            key: const Key('vault-pin'),
            controller: _pin,
            obscureText: true,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Vault PIN'),
            onSubmitted: (_) =>
                _run(() => _session.unlockWithDevice(pin: _pin.text)),
          ),
          gap,
          FilledButton(
            key: const Key('vault-pin-unlock'),
            onPressed: _busy
                ? null
                : () => _run(() => _session.unlockWithDevice(pin: _pin.text)),
            child: const Text('Unlock with PIN'),
          ),
          const Divider(height: SarvixSpacing.xl * 2),
        ],
        if (_quick?.kind == 'biometric') ...[
          OutlinedButton.icon(
            key: const Key('vault-biometric'),
            icon: const Icon(Icons.fingerprint),
            label: const Text('Unlock with fingerprint or face'),
            onPressed: _busy ? null : () => _run(_session.unlockWithDevice),
          ),
          const Divider(height: SarvixSpacing.xl * 2),
        ],
        _PasswordField(
          fieldKey: const Key('vault-unlock-master'),
          label: 'Master password',
          controller: _master,
          autofocus: _quick == null,
          onSubmitted: (_) =>
              _run(() => _session.unlockWithMaster(_master.text)),
        ),
        gap,
        FilledButton(
          key: const Key('vault-unlock'),
          onPressed: _busy
              ? null
              : () => _run(() => _session.unlockWithMaster(_master.text)),
          child: Text(_busy ? 'Unlocking…' : 'Unlock'),
        ),
        gap,
        TextButton(
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => const RecoverScreen()),
          ),
          child: const Text('Forgot your passwords? Use your recovery key'),
        ),
      ],
    );
  }
}

class RecoverScreen extends ConsumerStatefulWidget {
  const RecoverScreen({super.key});
  @override
  ConsumerState<RecoverScreen> createState() => _RecoverScreenState();
}

class _RecoverScreenState extends ConsumerState<RecoverScreen> {
  final _form = GlobalKey<FormState>();
  final _key = TextEditingController();
  final _master = TextEditingController();
  final _view = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_key, _master, _view]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(vaultSessionProvider.notifier)
          .recover(_key.text, _master.text, _view.text);
      if (mounted) Navigator.of(context).pop();
    } on Object catch (e) {
      setState(() => _error = vaultError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => SecureScreen(
    child: Form(
      key: _form,
      child: FormPage(
        title: 'Recover your Vault',
        subtitle:
            'Enter your recovery key and choose new passwords. Quick unlock '
            'is turned off on every device.',
        children: [
          if (_error != null) ErrorBanner(_error!),
          TextFormField(
            key: const Key('recover-key'),
            controller: _key,
            autocorrect: false,
            decoration: const InputDecoration(labelText: 'Recovery key'),
            validator: requiredField,
          ),
          gap,
          _PasswordField(
            fieldKey: const Key('recover-master'),
            label: 'New master password',
            controller: _master,
            validator: _newVaultPassword,
          ),
          gap,
          _PasswordField(
            fieldKey: const Key('recover-view'),
            label: 'New view password',
            controller: _view,
            validator: (v) => v == _master.text
                ? 'Use a different password from the master password'
                : _newVaultPassword(v),
          ),
          gap,
          FilledButton(
            onPressed: _busy ? null : _submit,
            child: Text(_busy ? 'Recovering…' : 'Recover'),
          ),
        ],
      ),
    ),
  );
}

/// Asks for the view password and runs [run] with it. Asks again after a
/// wrong password; returns null if the person cancels.
Future<T?> withViewPassword<T>(
  BuildContext context,
  String reason,
  Future<T> Function(String view) run,
) => showDialog<T>(
  context: context,
  builder: (_) => _ViewPrompt<T>(reason: reason, run: run),
);

class _ViewPrompt<T> extends StatefulWidget {
  const _ViewPrompt({required this.reason, required this.run});
  final String reason;
  final Future<T> Function(String view) run;
  @override
  State<_ViewPrompt<T>> createState() => _ViewPromptState<T>();
}

class _ViewPromptState<T> extends State<_ViewPrompt<T>> {
  final _view = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _view.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_view.text.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final result = await widget.run(_view.text);
      if (mounted) Navigator.of(context).pop(result);
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _error = vaultError(e);
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('View password'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(widget.reason),
        gap,
        if (_error != null) ErrorBanner(_error!),
        _PasswordField(
          fieldKey: const Key('view-password'),
          label: 'View password',
          controller: _view,
          autofocus: true,
          onSubmitted: (_) => _submit(),
        ),
      ],
    ),
    actions: [
      TextButton(
        onPressed: _busy ? null : () => Navigator.of(context).pop(),
        child: const Text('Cancel'),
      ),
      FilledButton(
        key: const Key('view-confirm'),
        onPressed: _busy ? null : _submit,
        child: Text(_busy ? 'Checking…' : 'Continue'),
      ),
    ],
  );
}
