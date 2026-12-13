import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:sarvix_core/modules/vault/crypto.dart';

String hex(List<int> b) =>
    b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();
Uint8List unhex(Object? o) {
  final s = o as String;
  return Uint8List.fromList([
    for (var i = 0; i < s.length; i += 2)
      int.parse(s.substring(i, i + 2), radix: 16),
  ]);
}

void main() {
  final vectors = jsonDecode(
    File('../contract/test-vectors/vault.json').readAsStringSync(),
  ) as Map<String, dynamic>;

  group('vault crypto vectors', () {
    final kdf = (vectors['kdf'] as List).cast<Map<String, dynamic>>();
    for (final (i, v) in kdf.indexed) {
      test('derives keys $i', () async {
        final kek = await deriveKek(
          v['password'] as String,
          fromB64(v['salt'] as String),
          KdfParams.fromJson(v['params'] as Map<String, dynamic>),
        );
        expect(hex(kek), v['kek']);
        final keys = await splitKek(kek);
        expect(hex(keys.wrapKey), v['wrapKey']);
        expect(hex(keys.authKey), v['authKey']);
      }, timeout: const Timeout(Duration(minutes: 2)));
    }

    test('matches HKDF', () async {
      final h = vectors['hkdf'] as Map<String, dynamic>;
      expect(hex(await hkdf(unhex(h['ikm']), h['info'] as String)), h['okm']);
    });

    for (final (i, v)
        in (vectors['envelopes'] as List)
            .cast<Map<String, dynamic>>()
            .indexed) {
      test('seals and opens envelope $i', () async {
        final key = unhex(v['key']);
        final text = v['plaintext'] as String;
        expect(
          await seal(
            key,
            utf8.encode(text),
            v['aad'] as String,
            iv: fromB64(v['iv'] as String),
          ),
          v['envelope'],
        );
        expect(
          utf8.decode(
            await open(key, v['envelope'] as String, v['aad'] as String),
          ),
          text,
        );
      });
    }

    test('recovery key', () async {
      final r = vectors['recovery'] as Map<String, dynamic>;
      final bytes = unhex(r['bytes']);
      expect(formatRecoveryKey(bytes), r['text']);
      expect(
        hex(parseRecoveryKey((r['text'] as String).toLowerCase())),
        r['bytes'],
      );
      expect(hex(await recoveryWrapKey(bytes)), r['wrapKey']);
    });
  });

  group('vault crypto failures', () {
    final key = randomBytes(32);

    test('rejects moved or tampered ciphertext and wrong keys', () async {
      final env = await seal(key, utf8.encode('secret'), Aad.itemSecret('a'));
      await expectLater(
        open(key, env, Aad.itemSecret('b')),
        throwsA(isA<VaultCryptoException>()),
      );
      await expectLater(
        open(randomBytes(32), env, Aad.itemSecret('a')),
        throwsA(isA<VaultCryptoException>()),
      );
      final file = await sealFile(key, randomBytes(100), Aad.fileBody('f'));
      file[file.length - 1] ^= 1;
      await expectLater(
        openFile(key, file, Aad.fileBody('f')),
        throwsA(isA<VaultCryptoException>()),
      );
    });

    test('rejects malformed recovery keys', () {
      expect(
        () => parseRecoveryKey('ABCD'),
        throwsA(isA<VaultCryptoException>()),
      );
    });
  });
}
