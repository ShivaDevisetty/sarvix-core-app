// Machine-readable zone parser, matching web/src/modules/ids/mrz.ts.
// Both run contract/test-vectors/vault.json "mrz".

class MrzChecks {
  const MrzChecks(
    this.documentNumber,
    this.birthDate,
    this.expiryDate,
    this.composite,
  );
  final bool documentNumber, birthDate, expiryDate;
  final bool? composite;
}

class MrzResult {
  const MrzResult({
    required this.format,
    required this.documentCode,
    required this.issuingState,
    required this.surname,
    required this.givenNames,
    required this.documentNumber,
    required this.nationality,
    required this.birthDate,
    required this.sex,
    required this.expiryDate,
    required this.optional,
    required this.checks,
  });
  final String format, documentCode, issuingState, surname, givenNames;
  final String documentNumber, nationality, sex, optional;
  final String? birthDate, expiryDate;
  final MrzChecks checks;
  bool get valid =>
      checks.documentNumber &&
      checks.birthDate &&
      checks.expiryDate &&
      checks.composite != false;
}

int _value(String c) {
  if (c == '<') return 0;
  final code = c.codeUnitAt(0);
  if (code >= 48 && code <= 57) return code - 48;
  return code - 55;
}

int checkDigit(String text) {
  const weights = [7, 3, 1];
  var sum = 0;
  for (var i = 0; i < text.length; i++) {
    sum += _value(text[i]) * weights[i % 3];
  }
  return sum % 10;
}

bool _verify(String field, String digit) =>
    RegExp(r'^\d$').hasMatch(digit) && checkDigit(field) == int.parse(digit);

const _digitise = {
  'O': '0',
  'Q': '0',
  'D': '0',
  'I': '1',
  'L': '1',
  'Z': '2',
  'S': '5',
  'B': '8',
  'G': '6',
  'T': '7',
};
const _letterise = {'0': 'O', '1': 'I', '2': 'Z', '5': 'S', '6': 'G', '8': 'B'};
String _digits(String s) =>
    s.replaceAllMapped(RegExp('[A-Z]'), (m) => _digitise[m[0]] ?? m[0]!);
String _letters(String s) =>
    s.replaceAllMapped(RegExp(r'\d'), (m) => _letterise[m[0]] ?? m[0]!);

String? _date(String yymmdd, bool birth, DateTime today) {
  if (!RegExp(r'^\d{6}$').hasMatch(yymmdd)) return null;
  final yy = int.parse(yymmdd.substring(0, 2));
  final mm = int.parse(yymmdd.substring(2, 4));
  final dd = int.parse(yymmdd.substring(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  final nowYY = today.toUtc().year % 100;
  final century = birth ? (yy > nowYY ? 1900 : 2000) : (yy >= 70 ? 1900 : 2000);
  final d = DateTime.utc(century + yy, mm, dd);
  if (d.month != mm) return null;
  return d.toIso8601String().substring(0, 10);
}

({String surname, String givenNames}) _names(String field) {
  if (!field.contains('<<')) return (surname: '', givenNames: '');
  final parts = _letters(field).split('<<');
  String clean(String s) => s.replaceAll(RegExp('<+'), ' ').trim();
  return (
    surname: clean(parts[0]),
    givenNames: clean(parts.length > 1 ? parts[1] : ''),
  );
}

String _sex(String c) => c == 'M'
    ? 'M'
    : c == 'F'
    ? 'F'
    : 'X';
String _trimFill(String s) =>
    s.replaceAll(RegExp(r'<+$'), '').replaceAll('<', ' ').trim();
String _fit(String line, int n) =>
    line.length >= n ? line.substring(0, n) : line.padRight(n, '<');

List<String> mrzLines(String text) => text
    .toUpperCase()
    .replaceAll(RegExp('[«‹＜]'), '<')
    .split(RegExp(r'\r?\n'))
    .map(
      (l) =>
          l.replaceAll(RegExp(r'\s+'), '').replaceAll(RegExp('[^A-Z0-9<]'), ''),
    )
    .where((l) => l.length >= 28 && l.contains('<'))
    .toList();

MrzResult? parseMrz(String text, {DateTime? today}) {
  final now = today ?? DateTime.now();
  final lines = mrzLines(text);
  for (var i = 0; i + 1 < lines.length; i++) {
    final a = lines[i];
    final b = lines[i + 1];
    if (a.length >= 42 && b.length >= 42) {
      return _twoLine(_fit(a, 44), _fit(b, 44), 'TD3', now);
    }
    if (a.length >= 34 && b.length >= 34 && a.length <= 40) {
      return _twoLine(_fit(a, 36), _fit(b, 36), 'TD2', now);
    }
    if (i + 2 < lines.length && a.length >= 28 && a.length <= 32) {
      return _td1(_fit(a, 30), _fit(b, 30), _fit(lines[i + 2], 30), now);
    }
  }
  return null;
}

MrzResult _twoLine(String l1, String l2, String format, DateTime today) {
  final long = format == 'TD3';
  final docNumber = l2.substring(0, 9);
  final birth = _digits(l2.substring(13, 19));
  final birthCheck = _digits(l2[19]);
  final expiry = _digits(l2.substring(21, 27));
  final expiryCheck = _digits(l2[27]);
  final optional = long ? l2.substring(28, 42) : l2.substring(28, 35);
  final composite = long ? l2[43] : l2[35];
  final compositeText = long
      ? l2.substring(0, 10) +
            birth +
            birthCheck +
            expiry +
            expiryCheck +
            l2.substring(28, 43)
      : l2.substring(0, 10) +
            birth +
            birthCheck +
            expiry +
            expiryCheck +
            optional;
  final isVisa = l1[0] == 'V';
  final names = _names(l1.substring(5));
  return MrzResult(
    format: format,
    documentCode: _trimFill(l1.substring(0, 2)),
    issuingState: _letters(_trimFill(l1.substring(2, 5))),
    surname: names.surname,
    givenNames: names.givenNames,
    documentNumber: _trimFill(docNumber),
    nationality: _letters(_trimFill(l2.substring(10, 13))),
    birthDate: _date(birth, true, today),
    sex: _sex(l2[20]),
    expiryDate: _date(expiry, false, today),
    optional: _trimFill(optional),
    checks: MrzChecks(
      _verify(docNumber, l2[9]),
      _verify(birth, birthCheck),
      _verify(expiry, expiryCheck),
      isVisa ? null : _verify(compositeText, _digits(composite)),
    ),
  );
}

MrzResult _td1(String l1, String l2, String l3, DateTime today) {
  final docNumber = l1.substring(5, 14);
  final birth = _digits(l2.substring(0, 6));
  final expiry = _digits(l2.substring(8, 14));
  final compositeText =
      l1.substring(5, 30) +
      birth +
      _digits(l2[6]) +
      expiry +
      _digits(l2[14]) +
      l2.substring(18, 29);
  final names = _names(l3);
  return MrzResult(
    format: 'TD1',
    documentCode: _trimFill(l1.substring(0, 2)),
    issuingState: _letters(_trimFill(l1.substring(2, 5))),
    surname: names.surname,
    givenNames: names.givenNames,
    documentNumber: _trimFill(docNumber),
    nationality: _letters(_trimFill(l2.substring(15, 18))),
    birthDate: _date(birth, true, today),
    sex: _sex(l2[7]),
    expiryDate: _date(expiry, false, today),
    optional: _trimFill(l1.substring(15, 30) + l2.substring(18, 29)),
    checks: MrzChecks(
      _verify(docNumber, l1[14]),
      _verify(birth, _digits(l2[6])),
      _verify(expiry, _digits(l2[14])),
      _verify(compositeText, _digits(l2[29])),
    ),
  );
}
