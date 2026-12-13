import 'dart:io' show Platform;
import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:health/health.dart';

import '../../api/life.dart';
import '../productivity/format.dart';

// Read-only health sync from Apple Health (iOS) and Health Connect (Android),
// docs/adr/0015. Watches and rings (Apple Watch, Fitbit, Pixel Watch, Samsung,
// Oura, WHOOP, Garmin) arrive through those two; none is connected directly.
// Nothing is ever written back to the phone's health store.

/// The types a person can choose to share (server HEALTH_TYPES).
const healthTypes = [
  ('steps', 'Steps'),
  ('distance', 'Walking and running distance'),
  ('active_energy', 'Active energy'),
  ('resting_energy', 'Resting energy'),
  ('exercise_minutes', 'Exercise minutes and workouts'),
  ('heart_rate', 'Heart rate'),
  ('resting_heart_rate', 'Resting heart rate'),
  ('hrv', 'Heart rate variability'),
  ('sleep', 'Sleep'),
  ('blood_oxygen', 'Blood oxygen'),
  ('respiratory_rate', 'Respiratory rate'),
  ('weight', 'Weight'),
  ('body_fat', 'Body fat'),
];

/// What one read returns, shaped like the server's HealthSyncRequest.
class HealthBatch {
  const HealthBatch({
    this.days = const [],
    this.body = const [],
    this.workouts = const [],
  });
  final List<Json> days;
  final List<Json> body;
  final List<Json> workouts;
}

/// The phone's health store. Faked in widget tests.
abstract class HealthAdapter {
  /// `apple_health`, `health_connect`, or null when this device has neither.
  String? get platform;

  /// Asks for read access to [types]; true when the person allowed it.
  Future<bool> authorize(Set<String> types);

  Future<HealthBatch> read(Set<String> types, DateTime from, DateTime to);
}

class NoHealthAdapter implements HealthAdapter {
  const NoHealthAdapter();
  @override
  String? get platform => null;
  @override
  Future<bool> authorize(Set<String> types) async => false;
  @override
  Future<HealthBatch> read(
    Set<String> types,
    DateTime from,
    DateTime to,
  ) async => const HealthBatch();
}

final healthAdapterProvider = Provider<HealthAdapter>(
  (ref) => Platform.isIOS || Platform.isAndroid
      ? DeviceHealthAdapter()
      : const NoHealthAdapter(),
);

/// A random id for this phone, kept on the phone, so the server can tell its
/// syncs apart from another phone's.
final healthDeviceIdProvider = FutureProvider<String>((ref) async {
  const storage = FlutterSecureStorage();
  const key = 'sarvix.health.deviceId';
  final existing = await storage.read(key: key);
  if (existing != null) return existing;
  final r = math.Random.secure();
  final id = List.generate(
    16,
    (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0'),
  ).join();
  await storage.write(key: key, value: id);
  return id;
});

/// Reads the last [days] days from the phone and sends them to the server.
/// Returns the server's counts (days, workouts, body).
Future<Json> syncHealth(
  WidgetRef ref,
  Set<String> types, {
  int days = 30,
}) async {
  final adapter = ref.read(healthAdapterProvider);
  final platform = adapter.platform;
  if (platform == null) throw StateError('No health store on this device');
  final now = DateTime.now();
  final from = DateTime(now.year, now.month, now.day - days + 1);
  final batch = await adapter.read(types, from, now);
  return ref.read(lifeApiProvider).healthSync({
    'deviceId': await ref.read(healthDeviceIdProvider.future),
    'platform': platform,
    'types': types.toList(),
    'days': batch.days,
    'body': batch.body,
    'workouts': batch.workouts,
  });
}

/// Health store access through the `health` package.
class DeviceHealthAdapter implements HealthAdapter {
  DeviceHealthAdapter();
  final _health = Health();
  bool _configured = false;

  bool get _ios => Platform.isIOS;

  @override
  String? get platform => _ios ? 'apple_health' : 'health_connect';

  Future<void> _ready() async {
    if (_configured) return;
    await _health.configure();
    _configured = true;
  }

  List<HealthDataType> _typesFor(String t) => switch (t) {
    'steps' => [HealthDataType.STEPS],
    'distance' => [
      _ios
          ? HealthDataType.DISTANCE_WALKING_RUNNING
          : HealthDataType.DISTANCE_DELTA,
    ],
    'active_energy' => [HealthDataType.ACTIVE_ENERGY_BURNED],
    'resting_energy' => [HealthDataType.BASAL_ENERGY_BURNED],
    'exercise_minutes' => [
      if (_ios) HealthDataType.EXERCISE_TIME,
      HealthDataType.WORKOUT,
    ],
    'heart_rate' => [HealthDataType.HEART_RATE],
    'resting_heart_rate' => [HealthDataType.RESTING_HEART_RATE],
    'hrv' => [
      _ios
          ? HealthDataType.HEART_RATE_VARIABILITY_SDNN
          : HealthDataType.HEART_RATE_VARIABILITY_RMSSD,
    ],
    'sleep' => [
      _ios ? HealthDataType.SLEEP_ASLEEP : HealthDataType.SLEEP_SESSION,
      HealthDataType.SLEEP_DEEP,
      HealthDataType.SLEEP_REM,
      HealthDataType.SLEEP_LIGHT,
      HealthDataType.SLEEP_AWAKE,
    ],
    'blood_oxygen' => [HealthDataType.BLOOD_OXYGEN],
    'respiratory_rate' => [HealthDataType.RESPIRATORY_RATE],
    'weight' => [HealthDataType.WEIGHT],
    'body_fat' => [HealthDataType.BODY_FAT_PERCENTAGE],
    _ => const [],
  };

  List<HealthDataType> _all(Set<String> types) =>
      {for (final t in types) ..._typesFor(t)}
          .where(_health.isDataTypeAvailable)
          .toList();

  @override
  Future<bool> authorize(Set<String> types) async {
    await _ready();
    if (!_ios && !await _health.isHealthConnectAvailable()) {
      await _health.installHealthConnect();
      return false;
    }
    final list = _all(types);
    return _health.requestAuthorization(
      list,
      permissions: [for (final _ in list) HealthDataAccess.READ],
    );
  }

  @override
  Future<HealthBatch> read(
    Set<String> types,
    DateTime from,
    DateTime to,
  ) async {
    await _ready();
    final points = _health.removeDuplicates(
      await _health.getHealthDataFromTypes(
        types: _all(types),
        startTime: from,
        endTime: to,
      ),
    );
    final days = <String, _Day>{};
    final body = <String, Json>{};
    final workouts = <Json>[];
    _Day day(DateTime t) => days.putIfAbsent(ymd(t), () => _Day());
    for (final p in points) {
      final v = p.value;
      if (p.type == HealthDataType.WORKOUT && v is WorkoutHealthValue) {
        workouts.add(_workout(p, v));
        continue;
      }
      if (v is! NumericHealthValue) continue;
      final n = v.numericValue.toDouble();
      final minutes = p.dateTo.difference(p.dateFrom).inSeconds / 60;
      final d = day(p.dateFrom);
      switch (p.type) {
        case HealthDataType.STEPS:
          d.add('steps', n);
        case HealthDataType.DISTANCE_WALKING_RUNNING ||
            HealthDataType.DISTANCE_DELTA:
          d.add('walkM', n);
        case HealthDataType.ACTIVE_ENERGY_BURNED:
          d.add('activeKcal', n);
        case HealthDataType.BASAL_ENERGY_BURNED:
          d.add('restingKcal', n);
        case HealthDataType.EXERCISE_TIME:
          d.add('exerciseMin', n);
        case HealthDataType.HEART_RATE:
          d.mean('heartRate', n);
        case HealthDataType.RESTING_HEART_RATE:
          d.mean('restingHr', n);
        case HealthDataType.HEART_RATE_VARIABILITY_SDNN ||
            HealthDataType.HEART_RATE_VARIABILITY_RMSSD:
          d.mean('hrv', n);
        case HealthDataType.BLOOD_OXYGEN:
          d.mean('spo2', n <= 1 ? n * 100 : n);
        case HealthDataType.RESPIRATORY_RATE:
          d.mean('respRate', n);
        case HealthDataType.SLEEP_ASLEEP || HealthDataType.SLEEP_SESSION:
          // Sleep counts for the day it ends on.
          day(p.dateTo).add('sleepMin', minutes);
        case HealthDataType.SLEEP_DEEP:
          day(p.dateTo).stage('deep', minutes);
        case HealthDataType.SLEEP_REM:
          day(p.dateTo).stage('rem', minutes);
        case HealthDataType.SLEEP_LIGHT:
          day(p.dateTo).stage('light', minutes);
        case HealthDataType.SLEEP_AWAKE:
          day(p.dateTo).stage('awake', minutes);
        case HealthDataType.WEIGHT:
          (body[ymd(p.dateFrom)] ??= {'date': ymd(p.dateFrom)})['weightKg'] =
              _round(n, 2);
        case HealthDataType.BODY_FAT_PERCENTAGE:
          (body[ymd(p.dateFrom)] ??= {'date': ymd(p.dateFrom)})['bodyFatPct'] =
              _round(n <= 1 ? n * 100 : n, 1);
        default:
          break;
      }
    }
    return HealthBatch(
      days: [for (final e in days.entries) e.value.toJson(e.key)],
      body: body.values.toList(),
      workouts: workouts,
    );
  }

  Json _workout(HealthDataPoint p, WorkoutHealthValue v) {
    final type = v.workoutActivityType.name;
    final cardio = switch (type) {
      'RUNNING' || 'RUNNING_TREADMILL' => 'run',
      'WALKING' => 'walk',
      'BIKING' || 'BIKING_STATIONARY' => 'cycle',
      'SWIMMING' || 'SWIMMING_POOL' || 'SWIMMING_OPEN_WATER' => 'swim',
      'ROWING' || 'ROWING_MACHINE' => 'row',
      'HIKING' => 'hike',
      _ => 'other',
    };
    final name = type.toLowerCase().replaceAll('_', ' ');
    return {
      'externalId': p.uuid,
      'date': ymd(p.dateFrom),
      'name': name.isEmpty
          ? 'Workout'
          : name[0].toUpperCase() + name.substring(1),
      'cardio': cardio,
      'startedAt': p.dateFrom.toUtc().toIso8601String(),
      'endedAt': p.dateTo.toUtc().toIso8601String(),
      'distanceM': v.totalDistance,
      'calories': v.totalEnergyBurned,
    };
  }
}

double _round(double v, int places) {
  final f = math.pow(10, places);
  return (v * f).round() / f;
}

/// Per-day totals and averages before they are sent.
class _Day {
  final _sum = <String, double>{};
  final _mean = <String, (double, int)>{};
  final _stages = <String, double>{};

  void add(String k, double v) => _sum[k] = (_sum[k] ?? 0) + v;
  void mean(String k, double v) {
    final (s, n) = _mean[k] ?? (0, 0);
    _mean[k] = (s + v, n + 1);
  }

  void stage(String k, double v) => _stages[k] = (_stages[k] ?? 0) + v;

  static const _ints = {'steps', 'heartRate', 'restingHr'};

  Json toJson(String date) {
    Object out(String k, double v) =>
        _ints.contains(k) ? v.round() : _round(v, 1);
    return {
      'date': date,
      for (final e in _sum.entries) e.key: out(e.key, e.value),
      for (final e in _mean.entries) e.key: out(e.key, e.value.$1 / e.value.$2),
      if (_stages.isNotEmpty)
        'sleepStages': {
          for (final e in _stages.entries) e.key: _round(e.value, 1),
        },
      if (!_sum.containsKey('sleepMin') && _stages.isNotEmpty)
        'sleepMin': _round(
          _stages.entries
              .where((e) => e.key != 'awake')
              .fold(0.0, (a, e) => a + e.value),
          1,
        ),
    };
  }
}
