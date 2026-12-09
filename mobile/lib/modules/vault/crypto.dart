// Vault cryptography (docs/adr/0014-vault-and-my-ids.md), matching
// web/src/modules/vault/crypto.ts byte for byte. Both run
// contract/test-vectors/vault.json; change them together.
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:unorm_dart/unorm_dart.dart' as unorm;

class KdfParams {
  const KdfParams({
    this.memoryKiB = 47104,
    this.iterations = 1,
    this.parallelism = 1,
  });

  factory KdfParams.fromJson(Map<String, dynamic> json) => KdfParams(
    memoryKiB: json['memoryKiB'] as int,
    iterations: json['iterations'] as int,
    parallelism: json['parallelism'] as int,
  );

  final int memoryKiB;
  final int iterations;
  final int parallelism;

  Map<String, dynamic> toJson() => {
    'alg': 'argon2id',
    'memoryKiB': memoryKiB,
    'iterations': iterations,
    'parallelism': parallelism,
  };
}

const envelopePrefix = 'sxv1';
final fileMagic = Uint8List.fromList([0x53, 0x58, 0x56, 0x31]); // "SXV1"

class VaultCryptoException implements Exception {
  const VaultCryptoException([
    this.message = 'Could not decrypt: wrong password or damaged data.',
  ]);
  final String message;
  @override
  String toString() => message;
}

final _random = Random.secure();
final _aes = AesGcm.with256bits();
final _hkdf = Hkdf(hmac: Hmac.sha256(), outputLength: 32);

Uint8List randomBytes(int length) =>
    Uint8List.fromList(List.generate(length, (_) => _random.nextInt(256)));

Uint8List encodeText(String text) =>
    Uint8List.fromList(utf8.encode(unorm.nfc(text)));

// --- base64url (no padding) -------------------------------------------------

String toB64(List<int> bytes) => base64Url.encode(bytes).replaceAll('=', '');

Uint8List fromB64(String text) {
  if (!RegExp(r'^[A-Za-z0-9_-]*$').hasMatch(text)) {
    throw const VaultCryptoException('Malformed data.');
  }
  return base64Url.decode(text.padRight((text.length + 3) ~/ 4 * 4, '='));
}

// --- key derivation ---------------------------------------------------------

Future<Uint8List> deriveKek(
  String password,
  List<int> salt, [
  KdfParams params = const KdfParams(),
]) async {
  final argon = Argon2id(
    memory: params.memoryKiB,
    iterations: params.iterations,
    parallelism: params.parallelism,
    hashLength: 32,
  );
  final key = await argon.deriveKey(
    secretKey: SecretKey(encodeText(password)),
    nonce: salt,
  );
  return Uint8List.fromList(await key.extractBytes());
}

Future<Uint8List> hkdf(List<int> ikm, String info) async {
  final key = await _hkdf.deriveKey(
    secretKey: SecretKey(ikm),
    nonce: Uint8List(32),
    info: utf8.encode(info),
  );
  return Uint8List.fromList(await key.extractBytes());
}

typedef SplitKeys = ({Uint8List wrapKey, Uint8List authKey});

Future<SplitKeys> splitKek(List<int> kek) async => (
  wrapKey: await hkdf(kek, 'sarvix-vault-wrap'),
  authKey: await hkdf(kek, 'sarvix-vault-auth'),
);

Future<Uint8List> recoveryWrapKey(List<int> recovery) =>
    hkdf(recovery, 'sarvix-vault-recovery');

Future<String> sha256Hex(List<int> bytes) async {
  final hash = await Sha256().hash(bytes);
  return hash.bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
}

// --- authenticated encryption ----------------------------------------------

/// AES-256-GCM. Returns iv and ciphertext||tag, the WebCrypto layout.
Future<({Uint8List iv, Uint8List ct})> encrypt(
  List<int> key,
  List<int> plaintext,
  String aad, {
  List<int>? iv,
}) async {
  if (key.length != 32) {
    throw const VaultCryptoException('Keys must be 32 bytes.');
  }
  final nonce = iv ?? randomBytes(12);
  final box = await _aes.encrypt(
    plaintext,
    secretKey: SecretKey(key),
    nonce: nonce,
    aad: utf8.encode(aad),
  );
  return (
    iv: Uint8List.fromList(nonce),
    ct: Uint8List.fromList([...box.cipherText, ...box.mac.bytes]),
  );
}

Future<Uint8List> decrypt(
  List<int> key,
  List<int> iv,
  List<int> ct,
  String aad,
) async {
  if (key.length != 32 || ct.length < 16) throw const VaultCryptoException();
  try {
    final clear = await _aes.decrypt(
      SecretBox(
        ct.sublist(0, ct.length - 16),
        nonce: iv,
        mac: Mac(ct.sublist(ct.length - 16)),
      ),
      secretKey: SecretKey(key),
      aad: utf8.encode(aad),
    );
    return Uint8List.fromList(clear);
  } on SecretBoxAuthenticationError {
    throw const VaultCryptoException();
  }
}

Future<String> seal(
  List<int> key,
  List<int> plaintext,
  String aad, {
  List<int>? iv,
}) async {
  final out = await encrypt(key, plaintext, aad, iv: iv);
  return '$envelopePrefix.${toB64(out.iv)}.${toB64(out.ct)}';
}

Future<Uint8List> open(List<int> key, String envelope, String aad) {
  final parts = envelope.split('.');
  if (parts.length != 3 || parts[0] != envelopePrefix) {
    throw const VaultCryptoException('Unsupported data format.');
  }
  final iv = fromB64(parts[1]);
  if (iv.length != 12) throw const VaultCryptoException('Malformed data.');
  return decrypt(key, iv, fromB64(parts[2]), aad);
}

Future<String> sealJson(List<int> key, Object? value, String aad) =>
    seal(key, encodeText(jsonEncode(value)), aad);

Future<T> openJson<T>(List<int> key, String envelope, String aad) async =>
    jsonDecode(utf8.decode(await open(key, envelope, aad))) as T;

Future<Uint8List> sealFile(
  List<int> key,
  List<int> plaintext,
  String aad,
) async {
  final out = await encrypt(key, plaintext, aad);
  return Uint8List.fromList([...fileMagic, ...out.iv, ...out.ct]);
}

Future<Uint8List> openFile(List<int> key, List<int> data, String aad) {
  if (data.length < 32 ||
      Iterable<int>.generate(4).any((i) => data[i] != fileMagic[i])) {
    throw const VaultCryptoException('Not an encrypted Sarvix file.');
  }
  return decrypt(key, data.sublist(4, 16), data.sublist(16), aad);
}

// --- recovery key -----------------------------------------------------------

const _b32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

String formatRecoveryKey(List<int> bytes) {
  var bits = 0;
  var value = 0;
  final out = StringBuffer();
  for (final byte in bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out.write(_b32[(value >> (bits - 5)) & 31]);
      bits -= 5;
    }
  }
  if (bits > 0) out.write(_b32[(value << (5 - bits)) & 31]);
  final text = out.toString();
  return [
    for (var i = 0; i < text.length; i += 4)
      text.substring(i, min(i + 4, text.length)),
  ].join('-');
}

Uint8List parseRecoveryKey(String text) {
  final clean = text.toUpperCase().replaceAll(RegExp(r'[\s-]'), '');
  if (clean.length != 52 || clean.split('').any((c) => !_b32.contains(c))) {
    throw const VaultCryptoException('That is not a valid recovery key.');
  }
  final out = <int>[];
  var bits = 0;
  var value = 0;
  for (final c in clean.split('')) {
    value = ((value << 5) | _b32.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.add((value >> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8List.fromList(out.take(32).toList());
}

// --- additional-data labels (shared with web) -------------------------------

abstract final class Aad {
  static const browseByMaster = 'vault|browse|master';
  static const secretByView = 'vault|secret|view';
  static const browseByRecovery = 'vault|browse|recovery';
  static const secretByRecovery = 'vault|secret|recovery';
  static String browseByDevice(String id) => 'vault|browse|device:$id';
  static String itemBrowse(String id) => 'item:$id|browse';
  static String itemSecret(String id) => 'item:$id|secret';
  static String idBrowse(String id) => 'id:$id|browse';
  static String idSecret(String id) => 'id:$id|secret';
  static String collection(String id) => 'collection:$id|name';
  static String fileKey(String id) => 'file:$id|key';
  static String fileBody(String id) => 'file:$id|body';
  static const backup = 'vault|backup';
}
