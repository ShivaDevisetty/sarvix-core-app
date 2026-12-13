// Pure Fitness maths, ported from web/src/modules/fitness/logic.ts.
// contract/test-vectors/fitness.json holds the cases both platforms pass.

const ozG = 28.349523125;
const lbKg = 0.45359237;

/// Rounds like JavaScript's Math.round (halves go up), to [places] decimals.
double roundJs(num v, [int places = 1]) {
  var f = 1.0;
  for (var i = 0; i < places; i++) {
    f *= 10;
  }
  return (v * f + 0.5).floorToDouble() / f;
}

/// kcal, protein, carbs, fat and fiber, plus sugar and sodiumMg when known.
typedef Nutrients = Map<String, num>;

const nutrientKeys = ['kcal', 'protein', 'carbs', 'fat', 'fiber'];

/// Grams for a quantity in a unit. Pieces and servings use the serving's grams.
double toGrams(num quantity, String unit, [num? servingGrams]) =>
    switch (unit) {
      'g' || 'ml' => quantity.toDouble(),
      'oz' => quantity * ozG,
      _ => quantity * (servingGrams ?? 100).toDouble(),
    };

/// Nutrients for [grams] of a food described per 100 g.
Nutrients scaleNutrients(Map<String, Object?> per100, num grams) {
  final f = grams / 100;
  num v(String k) => (per100[k] as num?) ?? 0;
  final out = <String, num>{
    'kcal': roundJs(v('kcal') * f, 0),
    'protein': roundJs(v('protein') * f),
    'carbs': roundJs(v('carbs') * f),
    'fat': roundJs(v('fat') * f),
    'fiber': roundJs(v('fiber') * f),
  };
  if (per100['sugar'] case final num s) out['sugar'] = roundJs(s * f);
  if (per100['sodiumMg'] case final num s) out['sodiumMg'] = roundJs(s * f, 0);
  return out;
}

Nutrients sumNutrients(Iterable<Map<String, Object?>> items) {
  final t = {for (final k in nutrientKeys) k: 0.0};
  for (final n in items) {
    for (final k in nutrientKeys) {
      t[k] = t[k]! + ((n[k] as num?) ?? 0);
    }
  }
  return {
    'kcal': roundJs(t['kcal']!, 0),
    for (final k in nutrientKeys.skip(1)) k: roundJs(t[k]!),
  };
}

double? bmi(num? weightKg, num? heightCm) {
  if (weightKg == null || heightCm == null || weightKg == 0 || heightCm == 0) {
    return null;
  }
  final m = heightCm / 100;
  return roundJs(weightKg / (m * m));
}

String? bmiBand(num? value) => value == null
    ? null
    : value < 18.5
    ? 'Under'
    : value < 25
    ? 'Healthy'
    : value < 30
    ? 'Over'
    : 'Obese';

/// Epley estimate of a one-rep max.
double estimated1rm(num weightKg, int reps) {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps == 1) return roundJs(weightKg);
  return roundJs(weightKg * (1 + reps / 30));
}

String formatWeight(num? kg, {bool imperial = false}) {
  if (kg == null) return '—';
  return imperial ? '${roundJs(kg / lbKg)} lb' : '${roundJs(kg)} kg';
}

/// m:ss, or h:mm:ss from an hour.
String formatClock(int totalSec) {
  final s = totalSec < 0 ? 0 : totalSec;
  final h = s ~/ 3600;
  final m = (s % 3600) ~/ 60;
  final sec = (s % 60).toString().padLeft(2, '0');
  return h > 0 ? '$h:${m.toString().padLeft(2, '0')}:$sec' : '$m:$sec';
}

/// "12" for whole numbers, "12.5" otherwise.
String trimNum(num v) =>
    v == v.roundToDouble() ? v.round().toString() : v.toString();
