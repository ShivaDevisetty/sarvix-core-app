import 'dart:math' as math;

import '../fitness/logic.dart' show roundJs;

// Pure Travel logic, ported from web/src/modules/travel/logic.ts.
// contract/test-vectors/travel.json holds the cases both platforms pass.

(double, double) _naturalEarthRaw(double lambda, double phi) {
  final p2 = phi * phi;
  final p4 = p2 * p2;
  return (
    lambda *
        (0.8707 -
            0.131979 * p2 +
            p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4))),
    phi *
        (1.007226 +
            p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4))),
  );
}

const mapWidth = 1000.0;
final double _halfX = _naturalEarthRaw(math.pi, 0).$1;
final double _halfY = _naturalEarthRaw(0, math.pi / 2).$2;
final double _scale = mapWidth / (2 * _halfX);
final double mapHeight = (2 * _halfY * _scale + 0.5).floorToDouble();

/// Map coordinates (0..mapWidth, 0..mapHeight, y down) for a position. The
/// country shapes in world-110m.json were drawn with this same projection.
(double, double) project(num lat, num lng) {
  final (x, y) = _naturalEarthRaw(lng * math.pi / 180, lat * math.pi / 180);
  return (
    roundJs(mapWidth / 2 + x * _scale),
    roundJs(mapHeight / 2 - y * _scale),
  );
}

class ParsedLink {
  const ParsedLink(this.provider, this.lat, this.lng, this.name);
  final String provider; // google, apple or other
  final double? lat;
  final double? lng;
  final String? name;
}

double? _num(String? v) => v == null ? null : double.tryParse(v);

bool _valid(double? lat, double? lng) =>
    lat != null && lng != null && lat.abs() <= 90 && lng.abs() <= 180;

final _pairRe = RegExp(
  r'^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$',
);

(double?, double?) _pair(String? s) {
  final m = s == null ? null : _pairRe.firstMatch(s);
  return m == null ? (null, null) : (_num(m[1]), _num(m[2]));
}

/// Reads coordinates and a place name from a Google Maps or Apple Maps link.
/// Short links (maps.app.goo.gl) carry nothing until opened, so they come back
/// with null coordinates and are kept as plain links.
ParsedLink parseMapLink(String raw) {
  final url = Uri.tryParse(raw.trim());
  if (url == null || !url.hasScheme || url.host.isEmpty) {
    return const ParsedLink('other', null, null, null);
  }
  final host = url.host.toLowerCase();
  final provider = host.contains('apple.com')
      ? 'apple'
      : host.contains('google.') || host.contains('goo.gl')
      ? 'google'
      : 'other';
  String text;
  try {
    text = Uri.decodeComponent(
      '${url.path}${url.hasQuery ? '?${url.query}' : ''}${url.hasFragment ? '#${url.fragment}' : ''}',
    ).replaceAll('+', ' ');
  } on ArgumentError {
    text = url.toString();
  }
  double? lat;
  double? lng;

  // Google: !3dLAT!4dLNG is the place itself; @LAT,LNG is the viewport centre.
  final bang = RegExp(r'!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)')
      .firstMatch(text);
  final at = RegExp(r'@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)').firstMatch(text);
  if (bang != null) {
    (lat, lng) = (_num(bang[1]), _num(bang[2]));
  } else if (at != null) {
    (lat, lng) = (_num(at[1]), _num(at[2]));
  }
  final params = url.queryParameters;
  for (final key in [
    'll',
    'q',
    'query',
    'destination',
    'daddr',
    'sll',
    'center',
  ]) {
    if (_valid(lat, lng)) break;
    (lat, lng) = _pair(params[key]);
  }
  if (!_valid(lat, lng)) (lat, lng) = (null, null);

  String? name;
  final place = RegExp(r'/maps/place/([^/]+)').firstMatch(url.path);
  if (place != null) {
    name = Uri.decodeComponent(place[1]!).replaceAll('+', ' ');
  } else {
    final q =
        params[provider == 'apple' ? 'q' : 'query'] ??
        params['q'] ??
        params['name'];
    if (q != null && _pair(q).$1 == null) name = q;
  }
  if (provider == 'apple' && params['name'] != null) name = params['name'];
  name = name?.trim();
  return ParsedLink(provider, lat, lng, (name?.isEmpty ?? true) ? null : name);
}

/// A link that opens a place, or directions to it, in the chosen map app.
String mapAppLink(
  String app, {
  required String name,
  double? lat,
  double? lng,
  bool directions = false,
}) {
  final coords = lat != null && lng != null ? '$lat,$lng' : null;
  final q = Uri.encodeComponent(coords ?? name);
  if (app == 'apple') {
    return directions
        ? 'https://maps.apple.com/?daddr=$q'
        : 'https://maps.apple.com/?q=${Uri.encodeComponent(name)}${coords != null ? '&ll=$coords' : ''}';
  }
  if (app == 'system' && coords != null) return 'geo:$coords?q=$q';
  return directions
      ? 'https://www.google.com/maps/dir/?api=1&destination=$q'
      : 'https://www.google.com/maps/search/?api=1&query=$q';
}
