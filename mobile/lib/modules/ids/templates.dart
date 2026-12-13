// My IDs templates from contract/id-templates.json (via templates.g.dart),
// matching web/src/modules/ids/templates.ts.
import 'dart:convert';

import 'templates.g.dart';

class IdField {
  const IdField(this.key, this.label, {this.secret = false});
  final String key, label;
  final bool secret;
}

class IdTemplate {
  const IdTemplate({
    required this.label,
    required this.number,
    required this.expires,
    required this.mrz,
    required this.pattern,
    required this.fields,
  });
  final String label, number;
  final bool expires, mrz;
  final String? pattern;
  final List<IdField> fields;
}

const idTypes = [
  'passport', 'visa', 'driving_licence', 'national_id', 'tax_id', //
  'residence_permit', 'work_permit', 'immigration', 'health_insurance',
  'voter_id', 'birth_certificate', 'membership', 'other',
];
const idReminderDays = [180, 90, 60, 30, 15, 7, 1];

final Map<String, dynamic> _data =
    jsonDecode(idTemplatesJson) as Map<String, dynamic>;
Map<String, dynamic> get _types => _data['types'] as Map<String, dynamic>;
Map<String, dynamic> get _countries =>
    _data['countries'] as Map<String, dynamic>;

List<({String code, String name})> get templateCountries => [
  for (final e in _countries.entries)
    (code: e.key, name: (e.value as Map<String, dynamic>)['name'] as String),
]..sort((a, b) => a.name.compareTo(b.name));

String typeLabel(String type) =>
    (_types[type] as Map<String, dynamic>)['label'] as String;

IdTemplate templateFor(String type, String country) {
  final base = _types[type] as Map<String, dynamic>;
  final o =
      (((_countries[country] as Map<String, dynamic>?)?['types']
              as Map<String, dynamic>?)?[type]
          as Map<String, dynamic>?) ??
      const {};
  return IdTemplate(
    label: (o['label'] ?? base['label']) as String,
    number: (o['number'] ?? base['number']) as String,
    expires: (o['expires'] ?? base['expires']) as bool,
    mrz: (o['mrz'] ?? base['mrz'] ?? false) as bool,
    pattern: o['pattern'] as String?,
    fields: [
      for (final f in base['fields'] as List)
        IdField(
          (f as Map<String, dynamic>)['key'] as String,
          f['label'] as String,
          secret: f['secret'] as bool? ?? false,
        ),
    ],
  );
}

bool? numberLooksValid(IdTemplate t, String value) {
  if (t.pattern == null || value.isEmpty) return null;
  final re = RegExp(t.pattern!);
  return re.hasMatch(value.trim().toUpperCase()) ||
      re.hasMatch(value.replaceAll(RegExp(r'[\s-]'), '').toUpperCase());
}

String? countryFromMrz(String alpha3) {
  final code = alpha3.replaceAll('<', '');
  for (final e in _countries.entries) {
    if ((e.value as Map<String, dynamic>)['alpha3'] == code) return e.key;
  }
  return null;
}

String? lastFour(String? n) {
  final clean = n?.replaceAll(RegExp(r'[\s-]'), '') ?? '';
  return clean.length >= 4 ? '•••• ${clean.substring(clean.length - 4)}' : null;
}

int daysBetween(String from, String to) =>
    DateTime.parse(to).difference(DateTime.parse(from)).inDays;

/// lifetime, none, expired, expiring or valid.
String expiryState({
  required bool lifetime,
  required String? expiryDate,
  required int warningDays,
  required String today,
}) {
  if (lifetime) return 'lifetime';
  if (expiryDate == null) return 'none';
  if (expiryDate.compareTo(today) < 0) return 'expired';
  return daysBetween(today, expiryDate) <= warningDays ? 'expiring' : 'valid';
}
