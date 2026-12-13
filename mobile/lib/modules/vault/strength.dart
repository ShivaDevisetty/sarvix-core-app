// Password strength, scored exactly as web/src/modules/vault/strength.ts.
// Both run contract/test-vectors/vault.json "strength".
import 'dart:math' as math;

class Strength {
  const Strength(this.score, this.bits, this.warnings);
  final int score;
  final double bits;
  final List<String> warnings;
  String get label => strengthLabels[score];
}

const strengthLabels = ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'];

const commonPasswords = {
  '123456', 'password', '12345678', 'qwerty', '123456789', '12345', '1234', //
  '111111', '1234567', 'dragon', '123123', 'baseball', 'abc123', 'football',
  'monkey', 'letmein', '696969', 'shadow', 'master', '666666', 'qwertyuiop',
  '123321', 'mustang', '1234567890', 'michael', '654321', 'superman',
  '1qaz2wsx', '7777777', '121212', '000000', 'qazwsx', '123qwe', 'killer',
  'trustno1', 'jordan', 'jennifer', 'zxcvbnm', 'asdfgh', 'hunter', 'buster',
  'soccer', 'harley', 'batman', 'andrew', 'tigger', 'sunshine', 'iloveyou',
  'welcome', 'admin', 'password1', 'passw0rd', 'princess', 'starwars',
  'login', 'solo', 'qwerty123', 'charlie', 'aa123456', 'donald',
};

const _sequences = [
  'abcdefghijklmnopqrstuvwxyz',
  '0123456789',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
];

bool _hasSequence(String lower) {
  for (final seq in _sequences) {
    final rev = seq.split('').reversed.join();
    for (var i = 0; i + 4 <= seq.length; i++) {
      if (lower.contains(seq.substring(i, i + 4)) ||
          lower.contains(rev.substring(i, i + 4))) {
        return true;
      }
    }
  }
  return false;
}

double _log2(num x) => math.log(x) / math.ln2;

Strength estimateStrength(String password) {
  final chars = password.runes.toList();
  if (chars.isEmpty) return const Strength(0, 0, ['Empty']);
  final lower = password.toLowerCase();
  final warnings = <String>[];

  var pool = 0;
  if (RegExp('[a-z]').hasMatch(password)) pool += 26;
  if (RegExp('[A-Z]').hasMatch(password)) pool += 26;
  if (RegExp('[0-9]').hasMatch(password)) pool += 10;
  if (RegExp(r'[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]').hasMatch(password)) {
    pool += 33;
  }
  if (chars.any((c) => c > 0x7e)) pool += 100;

  var effective = 0;
  var run = 0;
  for (var i = 0; i < chars.length; i++) {
    run = i > 0 && chars[i] == chars[i - 1] ? run + 1 : 1;
    if (run <= 2) effective++;
  }
  var bits = effective * _log2(pool);

  if (commonPasswords.contains(lower) ||
      commonPasswords.contains(lower.replaceAll(RegExp('[^a-z0-9]'), ''))) {
    bits = math.min(bits, 10);
    warnings.add('This is one of the most common passwords');
  }
  if (chars.toSet().length == 1) {
    bits = 0;
    warnings.add('Repeats one character');
  } else if (effective < chars.length) {
    warnings.add('Has repeated characters');
  }
  if (_hasSequence(lower)) {
    bits -= 15;
    warnings.add('Has a sequence such as 1234 or abcd');
  }
  if (RegExp(r'(19|20)\d\d').hasMatch(password)) {
    bits -= 8;
    warnings.add('Has a year, which is easy to guess');
  }
  if (chars.length < 12) warnings.add('Use at least 12 characters');

  bits = math.max(0, (bits * 10).round() / 10);
  var score = bits < 40
      ? 0
      : bits < 55
      ? 1
      : bits < 70
      ? 2
      : bits < 90
      ? 3
      : 4;
  if (chars.length < 12 && score > 2) score = 2;
  return Strength(score, bits.toDouble(), warnings);
}
