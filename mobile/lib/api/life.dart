import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api_client.dart';

// Calls for the Phase 6 modules (contract/openapi.json): Fitness, Travel and
// My Journey. Records stay as decoded JSON maps; the screens read the few
// fields they show through the helpers below, and send back plain maps.

typedef Json = Map<String, Object?>;

List<Json> jsonList(Object? raw) =>
    ((raw as List<Object?>?) ?? const []).cast<Json>().toList();

num? numOf(Object? v) => v as num?;
String str(Json j, String key, [String fallback = '']) =>
    (j[key] as String?) ?? fallback;

class LifeApi {
  LifeApi(this._api);
  final SarvixApi _api;

  static String _q(Map<String, String?> params) {
    final entries = params.entries.where((e) => e.value != null);
    if (entries.isEmpty) return '';
    return '?${entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value!)}').join('&')}';
  }

  Future<List<Json>> _items(String path) async =>
      jsonList((await _api.call('GET', path))['items']);

  // --- Fitness ----------------------------------------------------------------

  Future<Json> fitnessOverview() =>
      _api.call('GET', '/api/v1/fitness/overview');

  Future<Json> profile() => _api.call('GET', '/api/v1/fitness/profile');

  Future<List<Json>> workouts({String? from, String? to}) =>
      _items('/api/v1/fitness/workouts${_q({'from': from, 'to': to})}');

  Future<Json> workout(String id) =>
      _api.call('GET', '/api/v1/fitness/workouts/$id');

  Future<Json> createWorkout(Json body) =>
      _api.call('POST', '/api/v1/fitness/workouts', body: body);

  Future<Json> updateWorkout(String id, Json patch) =>
      _api.call('PATCH', '/api/v1/fitness/workouts/$id', body: patch);

  Future<List<Json>> foodEntries(String date) =>
      _items('/api/v1/fitness/food-entries${_q({'from': date, 'to': date})}');

  Future<Json> addFoodEntry(Json body) =>
      _api.call('POST', '/api/v1/fitness/food-entries', body: body);

  Future<void> deleteFoodEntry(String id) =>
      _api.call('DELETE', '/api/v1/fitness/food-entries/$id');

  Future<List<Json>> water(String date) =>
      _items('/api/v1/fitness/water${_q({'from': date, 'to': date})}');

  Future<Json> addWater(String date, int ml) => _api.call(
    'POST',
    '/api/v1/fitness/water',
    body: {'date': date, 'ml': ml},
  );

  /// Your foods, then the cache, then Open Food Facts and USDA.
  Future<(List<Json>, List<Json>)> searchFoods(String q) async {
    final r = await _api.call(
      'GET',
      '/api/v1/fitness/foods/search${_q({'q': q})}',
    );
    return (jsonList(r['foods']), jsonList(r['sources']));
  }

  /// The food for a barcode, or null when no source knows it.
  Future<Json?> barcode(String code) async {
    try {
      return await _api.call(
        'GET',
        '/api/v1/fitness/foods/barcode/${Uri.encodeComponent(code)}',
      );
    } on ApiException catch (e) {
      if (e.statusCode == 404) return null;
      rethrow;
    }
  }

  Future<List<Json>> bodyEntries() => _items('/api/v1/fitness/body');

  Future<Json> addBodyEntry(Json body) =>
      _api.call('POST', '/api/v1/fitness/body', body: body);

  Future<Json> healthSync(Json body) =>
      _api.call('POST', '/api/v1/fitness/health/sync', body: body);

  Future<List<Json>> healthConnections() async => jsonList(
    (await _api.call(
      'GET',
      '/api/v1/fitness/health/connections',
    ))['connections'],
  );

  /// Disconnects a device; with [purge] its synced data is deleted too.
  Future<void> disconnectHealth(
    String deviceId, {
    bool purge = false,
  }) => _api.call(
    'DELETE',
    '/api/v1/fitness/health/connections/${Uri.encodeComponent(deviceId)}${purge ? '?purge=1' : ''}',
  );

  // --- Travel -----------------------------------------------------------------

  Future<Json> travelOverview() => _api.call('GET', '/api/v1/travel/overview');

  Future<Json> tripSummary(String id) =>
      _api.call('GET', '/api/v1/travel/trips/$id/summary');

  Future<Json> createTrip(Json body) =>
      _api.call('POST', '/api/v1/travel/trips', body: body);

  Future<Json> updateTrip(String id, Json patch) =>
      _api.call('PATCH', '/api/v1/travel/trips/$id', body: patch);

  Future<void> deleteTrip(String id) =>
      _api.call('DELETE', '/api/v1/travel/trips/$id');

  Future<Json> completeTrip(
    String id, {
    required String today,
    required bool markVisited,
    required bool addMilestone,
  }) => _api.call(
    'POST',
    '/api/v1/travel/trips/$id/complete',
    body: {
      'today': today,
      'markVisited': markVisited,
      'addMilestone': addMilestone,
    },
  );

  Future<Json> createPlace(Json body) =>
      _api.call('POST', '/api/v1/travel/places', body: body);

  Future<Json> updatePlace(String id, Json patch) =>
      _api.call('PATCH', '/api/v1/travel/places/$id', body: patch);

  Future<void> deletePlace(String id) =>
      _api.call('DELETE', '/api/v1/travel/places/$id');

  Future<Json> addExpense(Json body) =>
      _api.call('POST', '/api/v1/travel/expenses', body: body);

  Future<void> deleteExpense(String id) =>
      _api.call('DELETE', '/api/v1/travel/expenses/$id');

  // --- My Journey -------------------------------------------------------------

  Future<Json> journeyOverview() =>
      _api.call('GET', '/api/v1/journey/overview');

  Future<Json> createMilestone(Json body) =>
      _api.call('POST', '/api/v1/journey/milestones', body: body);

  Future<Json> updateMilestone(String id, Json patch) =>
      _api.call('PATCH', '/api/v1/journey/milestones/$id', body: patch);

  Future<void> deleteMilestone(String id) =>
      _api.call('DELETE', '/api/v1/journey/milestones/$id');

  Future<Json> createGoal(Json body) =>
      _api.call('POST', '/api/v1/journey/goals', body: body);

  Future<Json> updateGoal(String id, Json patch) =>
      _api.call('PATCH', '/api/v1/journey/goals/$id', body: patch);

  /// Makes a To-Do task from a goal step; returns the updated goal.
  Future<Json> goalStepToTask(String goalId, String stepId) => _api.call(
    'POST',
    '/api/v1/journey/goals/$goalId/to-task',
    body: {'stepId': stepId},
  );
}

final lifeApiProvider = Provider<LifeApi>(
  (ref) => LifeApi(ref.watch(sarvixApiProvider)),
);

final fitnessOverviewProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(lifeApiProvider).fitnessOverview(),
);

final travelOverviewProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(lifeApiProvider).travelOverview(),
);

final tripProvider = FutureProvider.autoDispose.family<Json, String>(
  (ref, id) => ref.watch(lifeApiProvider).tripSummary(id),
);

final journeyOverviewProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(lifeApiProvider).journeyOverview(),
);
