import 'package:http/http.dart' as http;
import 'package:sarvix_core/modules/fitness/logic.dart';
import 'package:sarvix_core/modules/journey/logic.dart';

typedef Json = Map<String, Object?>;

/// In-memory Fitness, Travel and My Journey for widget tests. Shapes follow
/// web/src/contract/{fitness,travel,journey}.ts closely enough to drive the
/// screens; the maths the server owns (budgets, insights) is kept simple.
class FakeLife {
  static const today = '2026-12-09';
  int _ids = 0;
  String _id(String p) => '$p${++_ids}';

  // Fitness
  Json profile = {
    'units': 'metric',
    'heightCm': 175,
    'stepGoal': 8000,
    'restTimerSec': 60,
    'meals': [
      {'key': 'breakfast', 'name': 'Breakfast'},
      {'key': 'lunch', 'name': 'Lunch'},
      {'key': 'dinner', 'name': 'Dinner'},
      {'key': 'snacks', 'name': 'Snacks'},
    ],
  };
  final workouts = <Json>[];
  final foodEntries = <Json>[];
  final water = <Json>[];
  final body = <Json>[];
  final foods = <Json>[
    {
      'id': 'food-oats',
      'name': 'Rolled oats',
      'brand': '',
      'source': 'usda',
      'attribution': 'USDA FoodData Central',
      'liquid': false,
      'per100': {
        'kcal': 389,
        'protein': 16.9,
        'carbs': 66.3,
        'fat': 6.9,
        'fiber': 10.6,
      },
      'servings': [
        {'label': 'cup', 'grams': 80},
      ],
    },
  ];
  final barcodes = <String, Json>{
    '3017620422003': {
      'id': 'food-spread',
      'name': 'Hazelnut spread',
      'brand': 'Test brand',
      'source': 'off',
      'attribution': 'Open Food Facts (ODbL)',
      'liquid': false,
      'per100': {
        'kcal': 539,
        'protein': 6.3,
        'carbs': 57.5,
        'fat': 30.9,
        'fiber': 0,
      },
      'servings': [
        {'label': 'portion', 'grams': 15},
      ],
    },
  };
  final connections = <Json>[];
  final healthSyncs = <Json>[];

  // Travel
  final places = <Json>[];
  final trips = <Json>[];
  final expenses = <Json>[];

  // My Journey
  final milestones = <Json>[];
  final goals = <Json>[];
  final tasksMade = <String>[];

  Json addWorkout(
    String name, {
    String status = 'planned',
    List<Json> exercises = const [],
  }) {
    final w = {
      'id': _id('w'),
      'date': today,
      'name': name,
      'status': status,
      'startedAt': null,
      'endedAt': null,
      'pausedSec': 0,
      'exercises': exercises,
    };
    workouts.add(w);
    return w;
  }

  Json addMilestone(String title, String kind, {String status = 'past'}) {
    final m = {
      'id': _id('m'),
      'kind': kind,
      'title': title,
      'status': status,
      'startDate': '2020-06-01',
      'endDate': null,
      'organisation': '',
      'location': '',
      'description': '',
    };
    milestones.add(m);
    return m;
  }

  Json _nutrients(Iterable<Json> entries) => sumNutrients(
    entries
        .where((e) => e['planned'] != true)
        .map((e) => e['nutrients']! as Json),
  );

  Json _day(String date) {
    final waterMl = water
        .where((w) => w['date'] == date)
        .fold<num>(0, (a, w) => a + (w['ml']! as num));
    final weight = body
        .where((b) => b['date'] == date && b['weightKg'] != null)
        .lastOrNull;
    return {
      'date': date,
      'steps': date == today ? 4200 : null,
      'sleepMin': null,
      'weightKg': weight?['weightKg'],
      'waterMl': waterMl,
      'intake': _nutrients(foodEntries.where((e) => e['date'] == date)),
      'targets': {
        'kcal': 2200,
        'protein': 120,
        'carbs': 250,
        'fat': 70,
        'fiber': 30,
        'waterMl': 2500,
      },
    };
  }

  Json _budget(Json trip) {
    final cur = trip['currency']! as String;
    final mine = expenses.where((e) => e['tripId'] == trip['id']);
    num share(Json e) => (e['personalShare'] ?? e['amount'])! as num;
    final spent = mine
        .where((e) => e['currency'] == cur)
        .fold<num>(0, (a, e) => a + share(e));
    final other = <String, num>{};
    for (final e in mine.where((e) => e['currency'] != cur)) {
      other[e['currency']! as String] = (other[e['currency']] ?? 0) + share(e);
    }
    final budget = trip['budget'] as num?;
    return {
      'currency': cur,
      'budget': budget,
      'spent': spent,
      'remaining': budget == null ? null : budget - spent,
      'dailyAllowance': null,
      'progress': budget == null || budget == 0
          ? null
          : (spent / budget * 100).round(),
      'alert': null,
      'byCategory': const [],
      'otherCurrencies': [
        for (final e in other.entries) {'currency': e.key, 'spent': e.value},
      ],
    };
  }

  (int, Object?)? handle(http.Request request, Json body) {
    final seg = request.url.pathSegments.skip(2).toList();
    final q = request.url.queryParameters;
    Json? find(List<Json> list, String id) =>
        list.where((e) => e['id'] == id).firstOrNull;
    bool inRange(Json e) =>
        (q['from'] == null ||
            (e['date']! as String).compareTo(q['from']!) >= 0) &&
        (q['to'] == null || (e['date']! as String).compareTo(q['to']!) <= 0);

    switch ((request.method, seg)) {
      // --- Fitness
      case ('GET', ['fitness', 'overview']):
        final t = workouts
            .where((w) => w['date'] == today && w['status'] != 'skipped')
            .firstOrNull;
        return (
          200,
          {
            'today': _day(today),
            'todayWorkout': t,
            'week': [_day(today)],
            'profile': profile,
            'lastSync': healthSyncs.isEmpty ? null : '2026-12-09T08:00:00.000Z',
          },
        );
      case ('GET', ['fitness', 'workouts']):
        return (200, {'items': workouts.where(inRange).toList()});
      case ('POST', ['fitness', 'workouts']):
        return (201, addWorkout(body['name']! as String));
      case ('PATCH', ['fitness', 'workouts', final id]):
        final w = find(workouts, id);
        if (w == null) return (404, {'message': 'not found'});
        w.addAll(body);
        return (200, w);
      case ('GET', ['fitness', 'food-entries']):
        return (200, {'items': foodEntries.where(inRange).toList()});
      case ('POST', ['fitness', 'food-entries']):
        final e = {'id': _id('fe'), 'planned': false, ...body};
        foodEntries.add(e);
        return (201, e);
      case ('DELETE', ['fitness', 'food-entries', final id]):
        foodEntries.removeWhere((e) => e['id'] == id);
        return (204, null);
      case ('GET', ['fitness', 'water']):
        return (200, {'items': water.where(inRange).toList()});
      case ('POST', ['fitness', 'water']):
        final w = {'id': _id('wa'), ...body};
        water.add(w);
        return (201, w);
      case ('GET', ['fitness', 'foods', 'search']):
        final term = (q['q'] ?? '').toLowerCase();
        return (
          200,
          {
            'foods': foods
                .where(
                  (f) => (f['name']! as String).toLowerCase().contains(term),
                )
                .toList(),
            'sources': [
              {'source': 'usda', 'ok': true},
              {'source': 'off', 'ok': true},
            ],
          },
        );
      case ('GET', ['fitness', 'foods', 'barcode', final code]):
        final f = barcodes[code];
        return f == null ? (404, {'message': 'not found'}) : (200, f);
      case ('GET', ['fitness', 'body']):
        return (200, {'items': body});
      case ('POST', ['fitness', 'body']):
        final b = {'id': _id('b'), 'source': 'manual', ...body};
        this.body.add(b);
        return (201, b);
      case ('POST', ['fitness', 'health', 'sync']):
        healthSyncs.add(body);
        connections.removeWhere((c) => c['deviceId'] == body['deviceId']);
        connections.add({
          'deviceId': body['deviceId'],
          'platform': body['platform'],
          'types': body['types'],
          'connected': true,
          'lastSyncAt': '2026-12-09T08:00:00.000Z',
          'history': [
            {
              'at': '2026-12-09T08:00:00.000Z',
              'days': (body['days']! as List).length,
            },
          ],
        });
        for (final b in (body['body']! as List).cast<Json>()) {
          this.body.add({'id': _id('b'), 'source': body['platform'], ...b});
        }
        return (
          200,
          {
            'days': (body['days']! as List).length,
            'workouts': (body['workouts']! as List).length,
            'body': (body['body']! as List).length,
          },
        );
      case ('GET', ['fitness', 'health', 'connections']):
        return (200, {'connections': connections});
      case ('DELETE', ['fitness', 'health', 'connections', final id]):
        for (final c in connections.where((c) => c['deviceId'] == id)) {
          c['connected'] = false;
        }
        if (q['purge'] == '1') {
          this.body.removeWhere((b) => b['source'] != 'manual');
        }
        return (204, null);

      // --- Travel
      case ('GET', ['travel', 'overview']):
        List<Json> by(String s) =>
            trips.where((t) => t['status'] == s).toList();
        return (
          200,
          {
            'places': places,
            'upcoming': by('planned'),
            'current': by('ongoing'),
            'past': by('completed'),
            'stats': {
              'countries': places
                  .where(
                    (p) => p['kind'] == 'country' && p['status'] == 'visited',
                  )
                  .length,
              'cities': places
                  .where((p) => p['kind'] == 'city' && p['status'] == 'visited')
                  .length,
              'trips': by('completed').length,
              'wishlist': places.where((p) => p['status'] == 'wishlist').length,
            },
            'prefs': {'mapApp': 'google'},
          },
        );
      case ('POST', ['travel', 'places']):
        final p = {
          'id': _id('p'),
          'kind': 'country',
          'links': const [],
          ...body,
        };
        places.add(p);
        return (201, p);
      case ('PATCH', ['travel', 'places', final id]):
        final p = find(places, id)!..addAll(body);
        return (200, p);
      case ('DELETE', ['travel', 'places', final id]):
        places.removeWhere((p) => p['id'] == id);
        return (204, null);
      case ('POST', ['travel', 'trips']):
        final t = {
          'id': _id('t'),
          'status': 'planned',
          'budget': null,
          'categoryBudgets': const {},
          'placeIds': const [],
          'itinerary': const [],
          'transport': const [],
          'reservations': const [],
          'checklists': const [],
          ...body,
        };
        trips.add(t);
        return (201, t);
      case ('GET', ['travel', 'trips', final id, 'summary']):
        final t = find(trips, id);
        if (t == null) return (404, {'message': 'not found'});
        return (
          200,
          {
            'trip': t,
            'expenses': expenses.where((e) => e['tripId'] == id).toList(),
            'budget': _budget(t),
            'places': places
                .where((p) => (t['placeIds']! as List).contains(p['id']))
                .toList(),
          },
        );
      case ('PATCH', ['travel', 'trips', final id]):
        final t = find(trips, id)!..addAll(body);
        return (200, t);
      case ('DELETE', ['travel', 'trips', final id]):
        trips.removeWhere((t) => t['id'] == id);
        return (204, null);
      case ('POST', ['travel', 'trips', final id, 'complete']):
        final t = find(trips, id)!..['status'] = 'completed';
        if (body['addMilestone'] == true) {
          addMilestone(t['name']! as String, 'travel');
        }
        return (200, t);
      case ('POST', ['travel', 'expenses']):
        final e = {'id': _id('e'), ...body};
        expenses.add(e);
        return (201, e);
      case ('DELETE', ['travel', 'expenses', final id]):
        expenses.removeWhere((e) => e['id'] == id);
        return (204, null);

      // --- My Journey
      case ('GET', ['journey', 'overview']):
        int count(String s) => milestones.where((m) => m['status'] == s).length;
        final landmarks = <String, int>{
          for (final l in [
            'academy',
            'guild',
            'arena',
            'harbour',
            'treasury',
            'hearth',
            'observatory',
          ])
            l: 0,
        };
        for (final m in milestones) {
          landmarks[landmarkOf(m)] = landmarks[landmarkOf(m)]! + 1;
        }
        return (
          200,
          {
            'milestones': milestones,
            'goals': goals,
            'chapters': const [],
            'counts': {
              'past': count('past'),
              'present': count('present'),
              'future': count('future'),
              'goals': goals.length,
              'done': goals.where((g) => g['status'] == 'done').length,
            },
            'landmarks': landmarks,
            'prefs': {'appearance': 'day'},
          },
        );
      case ('POST', ['journey', 'milestones']):
        final m = {'id': _id('m'), ...body};
        milestones.add(m);
        return (201, m);
      case ('PATCH', ['journey', 'milestones', final id]):
        final m = find(milestones, id)!..addAll(body);
        return (200, m);
      case ('DELETE', ['journey', 'milestones', final id]):
        milestones.removeWhere((m) => m['id'] == id);
        return (204, null);
      case ('POST', ['journey', 'goals']):
        final g = {'id': _id('g'), 'progress': null, ...body};
        goals.add(g);
        return (201, g);
      case ('PATCH', ['journey', 'goals', final id]):
        final g = find(goals, id)!..addAll(body);
        return (200, g);
      case ('POST', ['journey', 'goals', final id, 'to-task']):
        final g = find(goals, id)!;
        final taskId = _id('task');
        tasksMade.add(taskId);
        g['steps'] = [
          for (final s in (g['steps']! as List).cast<Json>())
            s['id'] == body['stepId'] ? {...s, 'taskId': taskId} : s,
        ];
        return (201, g);
    }
    return null;
  }
}
