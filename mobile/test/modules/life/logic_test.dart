import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sarvix_core/modules/fitness/logic.dart';
import 'package:sarvix_core/modules/journey/logic.dart';
import 'package:sarvix_core/modules/travel/logic.dart';

// The same vectors the web tests check (web/scripts/life-data.ts writes them).
// The trip budget, weekly averages, source merging and recipes are computed
// on the server, so the app has no copy of them to check.
Map<String, Object?> _vectors(String name) =>
    jsonDecode(File('../contract/test-vectors/$name.json').readAsStringSync())
        as Map<String, Object?>;

List<Map<String, Object?>> _cases(Map<String, Object?> v, String key) =>
    (v[key]! as List<Object?>).cast<Map<String, Object?>>();

void main() {
  group('fitness vectors', () {
    final v = _vectors('fitness');

    test('units to grams', () {
      for (final c in _cases(v, 'toGrams')) {
        expect(
          toGrams(
            c['quantity']! as num,
            c['unit']! as String,
            c['servingGrams'] as num?,
          ),
          closeTo((c['grams']! as num).toDouble(), 0.001),
          reason: '$c',
        );
      }
    });

    test('nutrients scale to a portion', () {
      for (final c in _cases(v, 'scale')) {
        final out = scaleNutrients(
          c['per100']! as Map<String, Object?>,
          c['grams']! as num,
        );
        (c['out']! as Map<String, Object?>).forEach((k, want) {
          expect(
            out[k],
            closeTo((want! as num).toDouble(), 1e-9),
            reason: '$k in $c',
          );
        });
      }
    });

    test('nutrients add up', () {
      final c = v['sum']! as Map<String, Object?>;
      final out = sumNutrients(
        (c['items']! as List<Object?>).cast<Map<String, Object?>>(),
      );
      (c['out']! as Map<String, Object?>).forEach((k, want) {
        expect(out[k], closeTo((want! as num).toDouble(), 1e-9), reason: k);
      });
    });

    test('BMI and estimated one-rep max', () {
      for (final c in _cases(v, 'bmi')) {
        expect(
          bmi(c['weightKg'] as num?, c['heightCm'] as num?),
          c['bmi'],
          reason: '$c',
        );
      }
      for (final c in _cases(v, 'e1rm')) {
        expect(
          estimated1rm(c['weightKg']! as num, (c['reps']! as num).toInt()),
          closeTo((c['e1rm']! as num).toDouble(), 1e-9),
          reason: '$c',
        );
      }
    });
  });

  group('travel vectors', () {
    final v = _vectors('travel');

    test('map size and projection', () {
      final size = v['mapSize']! as Map<String, Object?>;
      expect(mapWidth, size['width']);
      expect(mapHeight, size['height']);
      for (final c in _cases(v, 'project')) {
        final (x, y) = project(c['lat']! as num, c['lng']! as num);
        expect((x, y), (c['x'], c['y']), reason: '$c');
      }
    });

    test('maps links', () {
      for (final c in _cases(v, 'links')) {
        final out = c['out']! as Map<String, Object?>;
        final got = parseMapLink(c['url']! as String);
        expect(got.provider, out['provider'], reason: '${c['url']}');
        expect(got.lat, out['lat'], reason: '${c['url']}');
        expect(got.lng, out['lng'], reason: '${c['url']}');
        expect(got.name, out['name'], reason: '${c['url']}');
      }
    });
  });

  test('journey goal progress', () {
    for (final c in _cases(_vectors('journey'), 'goalProgress')) {
      expect(
        goalProgress(c['goal']! as Map<String, Object?>),
        c['out'],
        reason: '$c',
      );
    }
  });

  test('milestones find their landmark', () {
    expect(landmarkOf({'kind': 'education', 'status': 'past'}), 'academy');
    expect(landmarkOf({'kind': 'travel', 'status': 'present'}), 'harbour');
    expect(landmarkOf({'kind': 'career', 'status': 'future'}), 'observatory');
  });

  test('workout clock', () {
    expect(formatClock(65), '1:05');
    expect(formatClock(3725), '1:02:05');
  });
}
