import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sarvix_core/money/money.dart';

/// Runs the same cases as web/src/lib/money.test.ts so both platforms agree.
void main() {
  final vectors =
      jsonDecode(File('../contract/test-vectors/money.json').readAsStringSync())
          as Map<String, Object?>;

  List<Map<String, Object?>> cases(String key) =>
      (vectors[key]! as List<Object?>).cast<Map<String, Object?>>();

  group('exponent', () {
    for (final c in cases('exponent')) {
      test('${c['currency']}', () {
        expect(currencyExponent(c['currency']! as String), c['exponent']);
      });
    }
  });

  group('round trip', () {
    for (final c in cases('roundTrip')) {
      test('${c['input']} ${c['currency']}', () {
        final currency = c['currency']! as String;
        expect(
          toMinor(c['input']! as String, currency),
          BigInt.parse(c['minor']! as String),
        );
        expect(
          fromMinor(BigInt.parse(c['minor']! as String), currency),
          c['output'],
        );
      });
    }
  });

  group('rejected', () {
    for (final c in cases('rejected')) {
      test('${c['input']} ${c['currency']}', () {
        expect(
          () => toMinor(c['input']! as String, c['currency']! as String),
          throwsRangeError,
        );
      });
    }
  });

  group('allocate', () {
    for (final c in cases('allocate')) {
      test('${c['total']} by ${c['weights']}', () {
        final weights = (c['weights']! as List<Object?>).cast<int>();
        final parts = [
          for (final p in (c['parts']! as List<Object?>).cast<String>())
            BigInt.parse(p),
        ];
        expect(allocate(BigInt.parse(c['total']! as String), weights), parts);
      });
    }
  });
}
