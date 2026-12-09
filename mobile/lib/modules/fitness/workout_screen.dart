import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/life.dart';
import '../../theme/tokens.g.dart';
import '../productivity/format.dart';
import 'exercises.g.dart';
import 'logic.dart';

final exerciseLibrary = (jsonDecode(exerciseLibraryJson) as List<Object?>)
    .cast<Json>();

/// The active workout: sets with the last time's numbers, a workout clock,
/// pause, and a rest timer after each set. Changes save as you go.
class WorkoutScreen extends ConsumerStatefulWidget {
  const WorkoutScreen({
    super.key,
    required this.workout,
    this.restSec = 90,
    this.clock,
  });
  final Json workout;
  final int restSec;

  /// Current time; replaced in tests.
  final DateTime Function()? clock;

  @override
  ConsumerState<WorkoutScreen> createState() => _WorkoutScreenState();
}

class _WorkoutScreenState extends ConsumerState<WorkoutScreen> {
  late Json _w = Map.of(widget.workout);
  Map<String, List<Json>> _previous = const {};
  Timer? _tick;
  Timer? _save;
  DateTime? _pausedAt;
  DateTime? _restUntil;

  DateTime _now() => (widget.clock ?? DateTime.now)();
  List<Json> get _exercises => jsonList(_w['exercises']);
  String get _id => _w['id']! as String;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
    if (_w['status'] == 'paused') _pausedAt = _now();
    _loadPrevious();
  }

  @override
  void dispose() {
    _tick?.cancel();
    if (_save?.isActive ?? false) {
      _save!.cancel();
      unawaited(_flush());
    }
    super.dispose();
  }

  /// The last completed sets of each exercise, from the past four months.
  Future<void> _loadPrevious() async {
    try {
      final today = str(_w, 'date');
      final past = await ref
          .read(lifeApiProvider)
          .workouts(from: addDaysYmd(today, -120), to: today);
      past.sort((a, b) => str(b, 'date').compareTo(str(a, 'date')));
      final found = <String, List<Json>>{};
      for (final w in past) {
        if (w['id'] == _id || w['status'] != 'completed') continue;
        for (final e in jsonList(w['exercises'])) {
          found.putIfAbsent(
            e['exerciseId']! as String,
            () => jsonList(e['sets']).where((s) => s['done'] == true).toList(),
          );
        }
      }
      if (mounted) setState(() => _previous = found);
    } catch (_) {
      // Previous numbers are a nice-to-have; the workout works without them.
    }
  }

  Future<void> _flush([Json? extra]) async {
    try {
      final saved = await ref.read(lifeApiProvider).updateWorkout(_id, {
        'exercises': _exercises,
        ...?extra,
      });
      if (mounted && extra != null) setState(() => _w = saved);
    } catch (e) {
      if (mounted) showError(context, e);
    }
  }

  void _changed(List<Json> exercises) {
    setState(() => _w['exercises'] = exercises);
    _save?.cancel();
    _save = Timer(const Duration(milliseconds: 600), _flush);
  }

  void _setField(int ei, int si, String key, Object? value) => _changed([
    for (final (i, e) in _exercises.indexed)
      i == ei
          ? {
              ...e,
              'sets': [
                for (final (j, s) in jsonList(e['sets']).indexed)
                  j == si ? {...s, key: value} : s,
              ],
            }
          : e,
  ]);

  Future<void> _start() => _flush({
    'status': 'in_progress',
    'startedAt': _now().toUtc().toIso8601String(),
  });

  Future<void> _pause() async {
    if (_w['status'] == 'paused') {
      final extra = _pausedAt == null
          ? 0
          : _now().difference(_pausedAt!).inSeconds;
      _pausedAt = null;
      await _flush({
        'status': 'in_progress',
        'pausedSec': ((_w['pausedSec'] as num?) ?? 0).toInt() + extra,
      });
    } else {
      _pausedAt = _now();
      await _flush({'status': 'paused'});
    }
  }

  Future<void> _finish() async {
    _save?.cancel();
    final extra = _pausedAt == null
        ? 0
        : _now().difference(_pausedAt!).inSeconds;
    await _flush({
      'status': 'completed',
      'endedAt': _now().toUtc().toIso8601String(),
      'pausedSec': ((_w['pausedSec'] as num?) ?? 0).toInt() + extra,
    });
    if (mounted) Navigator.of(context).pop(true);
  }

  int get _elapsed {
    final started = _w['startedAt'] == null
        ? null
        : DateTime.parse(_w['startedAt']! as String);
    if (started == null) return 0;
    final end = _pausedAt ?? _now();
    return end.difference(started).inSeconds -
        ((_w['pausedSec'] as num?) ?? 0).toInt();
  }

  Future<void> _addExercise() async {
    final picked = await showModalBottomSheet<Json>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const _ExercisePicker(),
    );
    if (picked == null) return;
    _changed([
      ..._exercises,
      {
        'exerciseId': picked['id'],
        'name': picked['name'],
        'notes': '',
        'restSec': widget.restSec,
        'sets': [
          {'reps': null, 'weightKg': null, 'done': false},
        ],
      },
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final status = str(_w, 'status');
    final live = status == 'in_progress' || status == 'paused';
    final restLeft = _restUntil == null
        ? 0
        : _restUntil!.difference(_now()).inSeconds;
    return Scaffold(
      appBar: AppBar(
        title: Text(str(_w, 'name')),
        actions: [
          if (live)
            IconButton(
              key: const Key('workout-pause'),
              tooltip: status == 'paused' ? 'Resume' : 'Pause',
              icon: Icon(status == 'paused' ? Icons.play_arrow : Icons.pause),
              onPressed: _pause,
            ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(SarvixSpacing.md),
          child: status == 'completed'
              ? const Text('Workout done.', textAlign: TextAlign.center)
              : live
              ? FilledButton(
                  key: const Key('workout-finish'),
                  onPressed: _finish,
                  child: const Text('Finish workout'),
                )
              : FilledButton(
                  key: const Key('workout-start'),
                  onPressed: _start,
                  child: const Text('Start workout'),
                ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        children: [
          if (live || status == 'completed')
            Text(
              formatClock(_elapsed),
              key: const Key('workout-clock'),
              style: theme.textTheme.displaySmall,
              textAlign: TextAlign.center,
            ),
          if (status == 'paused')
            const Text('Paused', textAlign: TextAlign.center),
          if (restLeft > 0)
            Card(
              key: const Key('rest-timer'),
              color: theme.colorScheme.secondaryContainer,
              child: ListTile(
                leading: const Icon(Icons.timer_outlined),
                title: Text('Rest ${formatClock(restLeft)}'),
                trailing: TextButton(
                  onPressed: () => setState(() => _restUntil = null),
                  child: const Text('Skip'),
                ),
              ),
            ),
          for (final (ei, e) in _exercises.indexed) ...[
            const SizedBox(height: SarvixSpacing.md),
            Text(str(e, 'name'), style: theme.textTheme.titleMedium),
            if (_previous[e['exerciseId']] case final prev?
                when prev.isNotEmpty)
              Text(
                'Last time: ${prev.map((s) => '${s['reps'] ?? '–'} × ${s['weightKg'] == null ? 'bodyweight' : '${trimNum(s['weightKg']! as num)} kg'}').join(', ')}',
                style: theme.textTheme.bodySmall,
              ),
            if (_best(e) case final best? when best > 0)
              Text(
                'Best set: estimated 1RM ${trimNum(best)} kg',
                style: theme.textTheme.bodySmall,
              ),
            for (final (si, s) in jsonList(e['sets']).indexed)
              Row(
                children: [
                  SizedBox(width: 28, child: Text('${si + 1}')),
                  Expanded(
                    child: _NumberField(
                      key: Key('set-$ei-$si-reps'),
                      label: 'Reps',
                      value: s['reps'] as num?,
                      integer: true,
                      onChanged: (v) => _setField(ei, si, 'reps', v),
                    ),
                  ),
                  const SizedBox(width: SarvixSpacing.sm),
                  Expanded(
                    child: _NumberField(
                      key: Key('set-$ei-$si-kg'),
                      label: 'kg',
                      value: s['weightKg'] as num?,
                      onChanged: (v) => _setField(ei, si, 'weightKg', v),
                    ),
                  ),
                  Checkbox(
                    key: Key('set-$ei-$si-done'),
                    value: s['done'] == true,
                    onChanged: (v) {
                      _setField(ei, si, 'done', v);
                      if (v == true) {
                        final rest = ((e['restSec'] as num?) ?? widget.restSec)
                            .toInt();
                        setState(
                          () =>
                              _restUntil = _now().add(Duration(seconds: rest)),
                        );
                      }
                    },
                  ),
                ],
              ),
            TextButton.icon(
              icon: const Icon(Icons.add),
              label: const Text('Add set'),
              onPressed: () {
                final sets = jsonList(e['sets']);
                final last = sets.lastOrNull;
                _changed([
                  for (final (i, x) in _exercises.indexed)
                    i == ei
                        ? {
                            ...x,
                            'sets': [
                              ...sets,
                              {
                                'reps': last?['reps'],
                                'weightKg': last?['weightKg'],
                                'done': false,
                              },
                            ],
                          }
                        : x,
                ]);
              },
            ),
          ],
          const SizedBox(height: SarvixSpacing.lg),
          OutlinedButton.icon(
            key: const Key('workout-add-exercise'),
            icon: const Icon(Icons.fitness_center),
            label: const Text('Add exercise'),
            onPressed: _addExercise,
          ),
        ],
      ),
    );
  }

  double? _best(Json e) {
    double? best;
    for (final s in jsonList(e['sets'])) {
      final reps = (s['reps'] as num?)?.toInt();
      final kg = s['weightKg'] as num?;
      if (s['done'] != true || reps == null || kg == null) continue;
      final v = estimated1rm(kg, reps);
      if (best == null || v > best) best = v;
    }
    return best;
  }
}

class _NumberField extends StatefulWidget {
  const _NumberField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.integer = false,
  });
  final String label;
  final num? value;
  final bool integer;
  final ValueChanged<num?> onChanged;

  @override
  State<_NumberField> createState() => _NumberFieldState();
}

class _NumberFieldState extends State<_NumberField> {
  late final _c = TextEditingController(
    text: widget.value == null ? '' : trimNum(widget.value!),
  );

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
    controller: _c,
    keyboardType: TextInputType.numberWithOptions(decimal: !widget.integer),
    decoration: InputDecoration(labelText: widget.label, isDense: true),
    onChanged: (t) {
      final v = num.tryParse(t.replaceAll(',', '.'));
      widget.onChanged(
        v == null
            ? null
            : widget.integer
            ? v.round()
            : v,
      );
    },
  );
}

class _ExercisePicker extends StatefulWidget {
  const _ExercisePicker();

  @override
  State<_ExercisePicker> createState() => _ExercisePickerState();
}

class _ExercisePickerState extends State<_ExercisePicker> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final shown = exerciseLibrary
        .where((e) => str(e, 'name').toLowerCase().contains(_q.toLowerCase()))
        .take(60)
        .toList();
    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.8,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(SarvixSpacing.lg),
            child: TextField(
              key: const Key('exercise-search'),
              autofocus: true,
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search),
                hintText: 'Find an exercise',
              ),
              onChanged: (v) => setState(() => _q = v),
            ),
          ),
          Expanded(
            child: ListView(
              children: [
                for (final e in shown)
                  ListTile(
                    title: Text(str(e, 'name')),
                    subtitle: Text(
                      (e['muscles']! as List<Object?>)
                          .join(', ')
                          .replaceAll('_', ' '),
                    ),
                    onTap: () => Navigator.of(context).pop(e),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
