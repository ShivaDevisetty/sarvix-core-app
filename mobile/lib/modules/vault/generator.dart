// Password and passphrase generator, matching web/src/modules/vault/generator.ts.
import 'dart:math';

import 'wordlist.g.dart';

final _random = Random.secure();

const _sets = {
  'lower': 'abcdefghijklmnopqrstuvwxyz',
  'upper': 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  'digits': '0123456789',
  'symbols': r'!@#$%^&*()-_=+[]{};:,.?/~',
};
final _ambiguous = RegExp('[Il1O0o]');

class PasswordOptions {
  const PasswordOptions({
    this.length = 20,
    this.lower = true,
    this.upper = true,
    this.digits = true,
    this.symbols = true,
    this.avoidAmbiguous = true,
  });
  final int length;
  final bool lower, upper, digits, symbols, avoidAmbiguous;

  PasswordOptions copyWith({
    int? length,
    bool? lower,
    bool? upper,
    bool? digits,
    bool? symbols,
    bool? avoidAmbiguous,
  }) => PasswordOptions(
    length: length ?? this.length,
    lower: lower ?? this.lower,
    upper: upper ?? this.upper,
    digits: digits ?? this.digits,
    symbols: symbols ?? this.symbols,
    avoidAmbiguous: avoidAmbiguous ?? this.avoidAmbiguous,
  );

  List<String> get _chosen =>
      [
            if (lower) 'lower',
            if (upper) 'upper',
            if (digits) 'digits',
            if (symbols) 'symbols',
          ]
          .map(
            (k) => avoidAmbiguous
                ? _sets[k]!.replaceAll(_ambiguous, '')
                : _sets[k]!,
          )
          .toList();
}

String generatePassword([PasswordOptions o = const PasswordOptions()]) {
  final sets = o._chosen;
  if (sets.isEmpty) {
    throw ArgumentError('Choose at least one kind of character');
  }
  final length = min(128, max(max(8, sets.length), o.length));
  final all = sets.join();
  final chars = [for (final s in sets) s[_random.nextInt(s.length)]];
  while (chars.length < length) {
    chars.add(all[_random.nextInt(all.length)]);
  }
  chars.shuffle(_random);
  return chars.join();
}

String generatePassphrase({
  int words = 6,
  String separator = '-',
  bool capitalize = true,
  bool addNumber = true,
}) {
  final count = min(12, max(4, words));
  final list = List.generate(count, (_) {
    final w = wordlist[_random.nextInt(wordlist.length)];
    return capitalize ? w[0].toUpperCase() + w.substring(1) : w;
  });
  if (addNumber) {
    final i = _random.nextInt(count);
    list[i] = '${list[i]}${_random.nextInt(10)}';
  }
  return list.join(separator);
}
