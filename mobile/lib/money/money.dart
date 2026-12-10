/// Money helpers, matching web/src/lib/money.ts (docs/adr/0004).
///
/// Amounts are integer minor units in [BigInt]. Decimal strings are parsed
/// digit by digit, never through floating point. Both implementations are
/// checked against contract/test-vectors/money.json.
library;

const _exponentOverrides = <String, int>{
  'BHD': 3,
  'IQD': 3,
  'JOD': 3,
  'KWD': 3,
  'LYD': 3,
  'OMR': 3,
  'TND': 3,
  'BIF': 0,
  'CLP': 0,
  'DJF': 0,
  'GNF': 0,
  'ISK': 0,
  'JPY': 0,
  'KMF': 0,
  'KRW': 0,
  'PYG': 0,
  'RWF': 0,
  'UGX': 0,
  'UYI': 0,
  'VND': 0,
  'VUV': 0,
  'XAF': 0,
  'XOF': 0,
  'XPF': 0,
};

final _currencyCode = RegExp(r'^[A-Z]{3}$');
final _amount = RegExp(r'^(-)?(\d+)(?:\.(\d+))?$');

/// Number of decimal places the currency uses.
int currencyExponent(String code) {
  if (!_currencyCode.hasMatch(code)) {
    throw RangeError('Invalid ISO 4217 currency code: $code');
  }
  return _exponentOverrides[code] ?? 2;
}

/// Parses "1234.5" into minor units; rejects excess precision.
BigInt toMinor(String amount, String currency) {
  final exp = currencyExponent(currency);
  final match = _amount.firstMatch(amount.trim());
  if (match == null) throw RangeError('Invalid amount: $amount');
  final negative = match.group(1) != null;
  final whole = match.group(2)!;
  final fraction = match.group(3) ?? '';
  if (fraction.length > exp) {
    throw RangeError('$currency allows at most $exp decimal places: $amount');
  }
  final minor = BigInt.parse(whole + fraction.padRight(exp, '0'));
  return negative ? -minor : minor;
}

/// Formats minor units as a plain decimal string ("1234.50").
String fromMinor(BigInt minor, String currency) {
  final exp = currencyExponent(currency);
  final negative = minor.isNegative;
  final digits = minor.abs().toString().padLeft(exp + 1, '0');
  final whole = digits.substring(0, digits.length - exp);
  final fraction = digits.substring(digits.length - exp);
  return '${negative ? '-' : ''}$whole${exp > 0 ? '.$fraction' : ''}';
}

/// Splits [total] by integer [weights]; parts always sum to [total].
List<BigInt> allocate(BigInt total, List<int> weights) {
  if (weights.isEmpty) throw RangeError('At least one weight is required');
  if (weights.any((w) => w < 0)) {
    throw RangeError('Weights must be non-negative integers');
  }
  final sum = BigInt.from(weights.fold<int>(0, (a, b) => a + b));
  if (sum == BigInt.zero) throw RangeError('Weights must not all be zero');

  final negative = total.isNegative;
  final abs = total.abs();
  final parts = [for (final w in weights) abs * BigInt.from(w) ~/ sum];
  final remainders =
      [
        for (var i = 0; i < weights.length; i++)
          (index: i, rest: abs * BigInt.from(weights[i]) % sum),
      ]..sort((a, b) {
        final byRest = b.rest.compareTo(a.rest);
        return byRest != 0 ? byRest : a.index - b.index;
      });
  var left = abs - parts.fold(BigInt.zero, (a, b) => a + b);
  for (final r in remainders) {
    if (left == BigInt.zero) break;
    parts[r.index] += BigInt.one;
    left -= BigInt.one;
  }
  return negative ? [for (final p in parts) -p] : parts;
}

/// Divides with round-half-to-even; [den] must be positive.
BigInt _divHalfEven(BigInt num, BigInt den) {
  final negative = num.isNegative;
  final abs = num.abs();
  var q = abs ~/ den;
  final r2 = (abs % den) * BigInt.two;
  if (r2 > den || (r2 == den && q.isOdd)) q += BigInt.one;
  return negative ? -q : q;
}

final _rate = RegExp(r'^(\d+)(?:\.(\d+))?$');

/// Parses a positive exchange rate such as "83.2512" into an exact fraction.
({BigInt num, BigInt den}) parseRate(String rate) {
  final match = _rate.firstMatch(rate.trim());
  if (match == null) throw RangeError('Invalid rate: $rate');
  final fraction = match.group(2) ?? '';
  if (fraction.length > 18) {
    throw RangeError('Rate has too many decimals: $rate');
  }
  final num = BigInt.parse(match.group(1)! + fraction);
  if (num == BigInt.zero) throw RangeError('Rate must be greater than zero');
  return (num: num, den: BigInt.from(10).pow(fraction.length));
}

/// Converts [minor] units of [from] into [to], where one unit of [from] is
/// worth [rate] units of [to]. Rounds once, half to even (docs/adr/0004).
BigInt convert(BigInt minor, String from, String to, String rate) {
  final r = parseRate(rate);
  final ten = BigInt.from(10);
  return _divHalfEven(
    minor * r.num * ten.pow(currencyExponent(to)),
    r.den * ten.pow(currencyExponent(from)),
  );
}

/// The rate from A to B given both rates from a common base, as a decimal
/// string with [digits] significant digits (half to even).
String crossRate(String baseToFrom, String baseToTo, {int digits = 10}) {
  final a = parseRate(baseToFrom);
  final b = parseRate(baseToTo);
  final num = b.num * a.den;
  final den = b.den * a.num;
  final ten = BigInt.from(10);
  final floor = ten.pow(digits - 1);
  var scale = 0;
  while (num * ten.pow(scale) ~/ den < floor) {
    scale++;
  }
  final scaled = _divHalfEven(num * ten.pow(scale), den);
  if (scale == 0) return scaled.toString();
  final text = scaled.toString().padLeft(scale + 1, '0');
  final whole = text.substring(0, text.length - scale);
  final fraction = text
      .substring(text.length - scale)
      .replaceFirst(RegExp(r'0+$'), '');
  return fraction.isEmpty ? whole : '$whole.$fraction';
}
