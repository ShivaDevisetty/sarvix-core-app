import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' show sha256;
import 'package:cryptography/cryptography.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Key-value storage for data kept on the device for offline use
/// (docs/adr/0006). Values are JSON text.
abstract class LocalStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);

  /// Keys that start with [prefix].
  Future<List<String>> keys(String prefix);

  /// Removes everything, including the encryption key.
  Future<void> clear();

  /// Bytes used on the device.
  Future<int> size();
}

/// In-memory store for tests and for platforms without a file system.
class MemoryLocalStore implements LocalStore {
  final values = <String, String>{};

  @override
  Future<String?> read(String key) async => values[key];
  @override
  Future<void> write(String key, String value) async => values[key] = value;
  @override
  Future<void> delete(String key) async => values.remove(key);
  @override
  Future<List<String>> keys(String prefix) async =>
      values.keys.where((k) => k.startsWith(prefix)).toList();
  @override
  Future<void> clear() async => values.clear();
  @override
  Future<int> size() async =>
      values.entries.fold<int>(0, (n, e) => n + e.key.length + e.value.length);
}

/// Files encrypted with AES-256-GCM under a random key kept in the platform
/// key store (Keychain / Android Keystore via flutter_secure_storage). Each
/// entry is one file named by the SHA-256 of its key; an encrypted index
/// lists the keys. Nothing is written in plain text.
class EncryptedFileStore implements LocalStore {
  EncryptedFileStore(this._directory, {FlutterSecureStorage? secure})
    : _secure = secure ?? const FlutterSecureStorage();

  final Future<Directory> Function() _directory;
  final FlutterSecureStorage _secure;
  static const _keyName = 'sarvix_offline_key_v1';
  static final _aes = AesGcm.with256bits();

  Directory? _dir;
  SecretKey? _key;
  Set<String>? _index;
  Future<void>? _opening;

  Future<void> _open() => _opening ??= () async {
    final dir = Directory('${(await _directory()).path}/sarvix_offline');
    await dir.create(recursive: true);
    var raw = await _secure.read(key: _keyName);
    if (raw == null) {
      final r = Random.secure();
      raw = base64Encode(List<int>.generate(32, (_) => r.nextInt(256)));
      await _secure.write(key: _keyName, value: raw);
    }
    _dir = dir;
    _key = SecretKey(base64Decode(raw));
    final index = await _readFile('index');
    _index = index == null
        ? <String>{}
        : (jsonDecode(index) as List<Object?>).cast<String>().toSet();
  }();

  String _name(String key) =>
      sha256.convert(utf8.encode(key)).toString().substring(0, 40);

  Future<String?> _readFile(String name) async {
    final file = File('${_dir!.path}/$name');
    if (!await file.exists()) return null;
    try {
      final bytes = await file.readAsBytes();
      final box = SecretBox.fromConcatenation(
        bytes,
        nonceLength: 12,
        macLength: 16,
      );
      return utf8.decode(await _aes.decrypt(box, secretKey: _key!));
    } on Object {
      // Corrupt or written under an older key: treat as missing.
      return null;
    }
  }

  Future<void> _writeFile(String name, String text) async {
    final box = await _aes.encrypt(utf8.encode(text), secretKey: _key!);
    final file = File('${_dir!.path}/$name.tmp');
    await file.writeAsBytes(Uint8List.fromList(box.concatenation()));
    await file.rename('${_dir!.path}/$name');
  }

  Future<void> _saveIndex() =>
      _writeFile('index', jsonEncode(_index!.toList()));

  @override
  Future<String?> read(String key) async {
    await _open();
    if (!_index!.contains(key)) return null;
    return _readFile(_name(key));
  }

  @override
  Future<void> write(String key, String value) async {
    await _open();
    await _writeFile(_name(key), value);
    if (_index!.add(key)) await _saveIndex();
  }

  @override
  Future<void> delete(String key) async {
    await _open();
    final file = File('${_dir!.path}/${_name(key)}');
    if (await file.exists()) await file.delete();
    if (_index!.remove(key)) await _saveIndex();
  }

  @override
  Future<List<String>> keys(String prefix) async {
    await _open();
    return _index!.where((k) => k.startsWith(prefix)).toList();
  }

  @override
  Future<void> clear() async {
    await _open();
    if (await _dir!.exists()) await _dir!.delete(recursive: true);
    await _secure.delete(key: _keyName);
    _opening = null;
    _index = null;
    _key = null;
  }

  @override
  Future<int> size() async {
    await _open();
    var total = 0;
    await for (final f in _dir!.list()) {
      if (f is File) total += await f.length();
    }
    return total;
  }
}
