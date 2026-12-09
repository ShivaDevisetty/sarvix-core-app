// The app side of the Vault (docs/adr/0014), matching
// web/src/modules/vault/session.ts. Keys live only in this object's memory:
// the browse key while unlocked, the secret key for one operation.
import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart' show AppLifecycleListener;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';

import '../../api/vault.dart';
import 'crypto.dart';

String _hex(List<int> b) =>
    b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();

KdfParams _kdf(Json? j) =>
    j == null ? const KdfParams() : KdfParams.fromJson(j);

typedef PasswordKeys = ({Uint8List wrapKey, String auth});

Future<PasswordKeys> passwordKeys(
  String password,
  String saltB64,
  KdfParams kdf,
) async {
  final kek = await deriveKek(password, fromB64(saltB64), kdf);
  final keys = await splitKek(kek);
  kek.fillRange(0, kek.length, 0);
  return (wrapKey: keys.wrapKey, auth: _hex(keys.authKey));
}

Future<PasswordKeys> _recoveryKeys(List<int> recovery) async => (
  wrapKey: await recoveryWrapKey(recovery),
  auth: _hex(await hkdf(recovery, 'sarvix-vault-recovery-auth')),
);

class VaultState {
  const VaultState({this.status, this.unlocked = false});
  final VaultStatus? status;
  final bool unlocked;
}

/// What this device remembers for quick unlock: the device id and a random
/// device key. Biometric unlock uses the key as is; PIN unlock mixes in the
/// PIN, so the server's attempt limit protects a short PIN.
class DeviceKeyStore {
  const DeviceKeyStore([this._storage = const FlutterSecureStorage()]);
  final FlutterSecureStorage _storage;
  static const _key = 'sarvix.vault.device';

  Future<({String id, String kind, Uint8List key})?> read() async {
    final raw = await _storage.read(key: _key);
    if (raw == null) return null;
    final j = jsonDecode(raw) as Map<String, dynamic>;
    return (
      id: j['id'] as String,
      kind: j['kind'] as String,
      key: fromB64(j['key'] as String),
    );
  }

  Future<void> write(String id, String kind, List<int> key) => _storage.write(
    key: _key,
    value: jsonEncode({'id': id, 'kind': kind, 'key': toB64(key)}),
  );

  Future<void> clear() => _storage.delete(key: _key);
}

/// Asks for the fingerprint or face. Tests replace it.
class BiometricGate {
  const BiometricGate();
  Future<bool> available() async {
    try {
      final auth = LocalAuthentication();
      return await auth.isDeviceSupported() && await auth.canCheckBiometrics;
    } on Object {
      return false;
    }
  }

  Future<bool> confirm(String reason) async {
    try {
      return await LocalAuthentication().authenticate(
        localizedReason: reason,
        biometricOnly: true,
      );
    } on Object {
      return false;
    }
  }
}

/// Key-derivation cost for new passwords. Tests use a cheap one.
final vaultKdfProvider = Provider<KdfParams>((_) => const KdfParams());

final deviceKeyStoreProvider = Provider<DeviceKeyStore>(
  (_) => const DeviceKeyStore(),
);
final biometricGateProvider = Provider<BiometricGate>(
  (_) => const BiometricGate(),
);

class VaultSession extends Notifier<VaultState> {
  Uint8List? _browseKey;
  Timer? _idle;
  Timer? _clip;

  VaultApi get _api => ref.read(vaultApiProvider);

  @override
  VaultState build() {
    // Lock as soon as the app is hidden (home screen, app switcher, screen off).
    final lifecycle = AppLifecycleListener(onHide: lock);
    ref.onDispose(() {
      lifecycle.dispose();
      _wipe();
    });
    return const VaultState();
  }

  VaultStatus? get status => state.status;
  VaultSettings get settings => state.status?.settings ?? const VaultSettings();

  Future<VaultStatus> refresh() async {
    final s = await _api.status();
    state = VaultState(status: s, unlocked: _browseKey != null);
    return s;
  }

  void _start(Uint8List browseKey, VaultStatus status) {
    _browseKey?.fillRange(0, _browseKey!.length, 0);
    _browseKey = browseKey;
    state = VaultState(status: status, unlocked: true);
    touch();
  }

  /// Locks the Vault: drops the browse key and any pending timers.
  void lock() {
    _wipe();
    if (state.unlocked) state = VaultState(status: state.status);
  }

  void _wipe() {
    _idle?.cancel();
    _clip?.cancel();
    final key = _browseKey;
    if (key != null) key.fillRange(0, key.length, 0);
    _browseKey = null;
  }

  /// Restarts the inactivity timer. The gate calls it on every touch.
  void touch() {
    if (_browseKey == null) return;
    _idle?.cancel();
    _idle = Timer(Duration(minutes: settings.autoLockMinutes), lock);
  }

  Uint8List get _key {
    final k = _browseKey;
    if (k == null) throw StateError('The Vault is locked');
    return k;
  }

  // --- setup, unlock, recovery ---

  Future<String> setup(String master, String view) async {
    if (master == view) {
      throw ArgumentError(
        'The view password must be different from the master password',
      );
    }
    final kdf = ref.read(vaultKdfProvider);
    final saltMaster = toB64(randomBytes(16));
    final saltView = toB64(randomBytes(16));
    final m = await passwordKeys(master, saltMaster, kdf);
    final v = await passwordKeys(view, saltView, kdf);
    final browse = randomBytes(32);
    final secret = randomBytes(32);
    final recovery = randomBytes(32);
    final r = await _recoveryKeys(recovery);
    final status = await _api.setup({
      'kdf': kdf.toJson(),
      'saltMaster': saltMaster,
      'saltView': saltView,
      'authMaster': m.auth,
      'authView': v.auth,
      'authRecovery': r.auth,
      'browseKeyByMaster': await seal(m.wrapKey, browse, Aad.browseByMaster),
      'secretKeyByView': await seal(v.wrapKey, secret, Aad.secretByView),
      'browseKeyByRecovery': await seal(
        r.wrapKey,
        browse,
        Aad.browseByRecovery,
      ),
      'secretKeyByRecovery': await seal(
        r.wrapKey,
        secret,
        Aad.secretByRecovery,
      ),
    });
    secret.fillRange(0, 32, 0);
    _start(browse, status);
    final text = formatRecoveryKey(recovery);
    recovery.fillRange(0, 32, 0);
    return text;
  }

  Future<void> confirmRecoverySaved() async {
    await _api.confirmRecovery();
    await refresh();
  }

  Future<void> unlockWithMaster(String master) async {
    final s = await _api.status();
    final m = await passwordKeys(master, s.saltMaster!, _kdf(s.kdf));
    final wrapped = await _api.unlock(m.auth);
    // Offline, the saved wrapped key is opened here instead of the server
    // checking the password, so wrong tries are counted on the device.
    final engine = _api.client.offline;
    final offline = engine != null && !engine.status.value.online;
    final Uint8List browse;
    try {
      browse = await open(m.wrapKey, wrapped, Aad.browseByMaster);
    } on VaultCryptoException {
      if (offline) {
        await engine.setFailedUnlocks(await engine.failedUnlocks() + 1);
      }
      rethrow;
    }
    if (engine != null) await engine.setFailedUnlocks(0);
    _start(browse, s);
  }

  Future<void> recover(String recoveryText, String master, String view) async {
    if (master == view) {
      throw ArgumentError(
        'The view password must be different from the master password',
      );
    }
    final recovery = parseRecoveryKey(recoveryText);
    final r = await _recoveryKeys(recovery);
    final wraps = await _api.recoveryWraps();
    final Uint8List browse;
    try {
      browse = await open(
        r.wrapKey,
        wraps['browseKeyByRecovery']! as String,
        Aad.browseByRecovery,
      );
    } on VaultCryptoException {
      throw const VaultCryptoException(
        'That recovery key does not match this Vault.',
      );
    }
    final secret = await open(
      r.wrapKey,
      wraps['secretKeyByRecovery']! as String,
      Aad.secretByRecovery,
    );
    final kdf = ref.read(vaultKdfProvider);
    final saltMaster = toB64(randomBytes(16));
    final saltView = toB64(randomBytes(16));
    final m = await passwordKeys(master, saltMaster, kdf);
    final v = await passwordKeys(view, saltView, kdf);
    await _api.recover({
      'authRecovery': r.auth,
      'kdf': kdf.toJson(),
      'saltMaster': saltMaster,
      'saltView': saltView,
      'authMaster': m.auth,
      'authView': v.auth,
      'browseKeyByMaster': await seal(m.wrapKey, browse, Aad.browseByMaster),
      'secretKeyByView': await seal(v.wrapKey, secret, Aad.secretByView),
    });
    secret.fillRange(0, 32, 0);
    await ref.read(deviceKeyStoreProvider).clear();
    _start(browse, await _api.status());
  }

  // --- quick unlock (browse layer only) ---

  static Future<Uint8List> _deviceSecret(
    List<int> key,
    String kind,
    String? pin,
  ) => kind == 'pin'
      ? hkdf([...key, ...encodeText(pin ?? '')], 'sarvix-vault-pin')
      : Future.value(Uint8List.fromList(key));

  Future<({String id, String kind})?> quickUnlock() async {
    final saved = await ref.read(deviceKeyStoreProvider).read();
    return saved == null ? null : (id: saved.id, kind: saved.kind);
  }

  /// Turns on biometric or PIN unlock for this device. Needs the master password.
  Future<void> enableQuickUnlock({
    required String kind,
    required String master,
    String? pin,
    required String label,
  }) async {
    final s = status ?? await refresh();
    final m = await passwordKeys(master, s.saltMaster!, _kdf(s.kdf));
    final id = _uuid();
    final key = randomBytes(32);
    final secret = await _deviceSecret(key, kind, pin);
    final split = await splitKek(secret);
    await _api.registerDevice({
      'id': id,
      'kind': kind,
      'label': label,
      'wrappedKey': await seal(split.wrapKey, _key, Aad.browseByDevice(id)),
      'auth': _hex(split.authKey),
      'authMaster': m.auth,
    });
    await ref.read(deviceKeyStoreProvider).write(id, kind, key);
  }

  Future<void> unlockWithDevice({String? pin}) async {
    final saved = await ref.read(deviceKeyStoreProvider).read();
    if (saved == null) {
      throw StateError('Quick unlock is not set up on this device');
    }
    if (saved.kind == 'biometric' &&
        !await ref.read(biometricGateProvider).confirm('Unlock your Vault')) {
      throw const VaultCryptoException('Not confirmed.');
    }
    final s = await _api.status();
    final secret = await _deviceSecret(saved.key, saved.kind, pin);
    final split = await splitKek(secret);
    final wrapped = await _api.unlockDevice(saved.id, _hex(split.authKey));
    _start(await open(split.wrapKey, wrapped, Aad.browseByDevice(saved.id)), s);
  }

  Future<void> disableQuickUnlock() async {
    final saved = await ref.read(deviceKeyStoreProvider).read();
    if (saved != null) await _api.revokeDevice(saved.id).catchError((_) {});
    await ref.read(deviceKeyStoreProvider).clear();
  }

  // --- view-password operations ---

  Future<PasswordKeys> viewKeys(String view) async {
    final s = status ?? await refresh();
    return passwordKeys(view, s.saltView!, _kdf(s.kdf));
  }

  /// Runs [fn] with the secret key, then wipes it.
  Future<T> withSecretKey<T>(
    String view,
    Future<T> Function(Uint8List key, String authView) fn,
  ) async {
    final v = await viewKeys(view);
    final wrapped = await _api.verifyView(v.auth);
    final key = await open(v.wrapKey, wrapped, Aad.secretByView);
    try {
      return await fn(key, v.auth);
    } finally {
      key.fillRange(0, key.length, 0);
    }
  }

  Future<Map<String, dynamic>> revealItem(String id, String view) => _reveal(
    view,
    id,
    (auth) => _api.revealItem(id, auth),
    Aad.itemSecret(id),
  );
  Future<Map<String, dynamic>> revealDocument(String id, String view) =>
      _reveal(
        view,
        id,
        (auth) => _api.revealDocument(id, auth),
        Aad.idSecret(id),
      );

  Future<Map<String, dynamic>> _reveal(
    String view,
    String id,
    Future<Revealed> Function(String) call,
    String aad,
  ) async {
    final v = await viewKeys(view);
    final r = await call(v.auth);
    final key = await open(v.wrapKey, r.secretKeyByView, Aad.secretByView);
    try {
      return await openJson<Map<String, dynamic>>(key, r.secretBlob, aad);
    } finally {
      key.fillRange(0, key.length, 0);
    }
  }

  Future<String> sealBrowse(String aad, Object? value) =>
      sealJson(_key, value, aad);
  Future<T> openBrowse<T>(String aad, String envelope) =>
      openJson<T>(_key, envelope, aad);

  // --- clipboard ---

  /// Copies a secret and clears the clipboard after the configured time if it still holds it.
  Future<int> copySecret(String value, {String? recordId}) async {
    await Clipboard.setData(ClipboardData(text: value));
    final seconds = settings.clipboardSeconds;
    _clip?.cancel();
    _clip = Timer(Duration(seconds: seconds), () async {
      final now = await Clipboard.getData(Clipboard.kTextPlain);
      if (now?.text == value) {
        await Clipboard.setData(const ClipboardData(text: ''));
      }
    });
    unawaited(_api.recordEvent('copy', recordId: recordId).catchError((_) {}));
    return seconds;
  }

  Future<void> updateSettings(Json patch) async {
    final next = await _api.updateSettings(patch);
    final s = state.status;
    if (s != null) {
      state = VaultState(
        status: VaultStatus(
          exists: s.exists,
          kdf: s.kdf,
          saltMaster: s.saltMaster,
          saltView: s.saltView,
          recoveryConfirmed: s.recoveryConfirmed,
          settings: next,
          lastBackupAt: s.lastBackupAt,
          lockedUntil: s.lockedUntil,
        ),
        unlocked: state.unlocked,
      );
    }
    touch();
  }
}

String _uuid() {
  final b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  final h = _hex(b);
  return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}';
}

String newRecordId() => _uuid();

final vaultSessionProvider = NotifierProvider<VaultSession, VaultState>(
  VaultSession.new,
);
