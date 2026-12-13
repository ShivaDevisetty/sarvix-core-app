import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/life.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/life_widgets.dart';
import '../productivity/format.dart';
import 'food_screen.dart';
import 'health_sync.dart';
import 'logic.dart';
import 'workout_screen.dart';

final _foodDayProvider = FutureProvider.autoDispose
    .family<(List<Json>, List<Json>), String>((ref, date) async {
      final api = ref.watch(lifeApiProvider);
      return (await api.foodEntries(date), await api.water(date));
    });

final _bodyProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(lifeApiProvider).bodyEntries(),
);

final _connectionsProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(lifeApiProvider).healthConnections(),
);

/// Fitness: today, food, body and health sync. Planning routines, reports and
/// insights are on the web for now.
class FitnessScreen extends ConsumerStatefulWidget {
  const FitnessScreen({super.key});

  @override
  ConsumerState<FitnessScreen> createState() => _FitnessScreenState();
}

class _FitnessScreenState extends ConsumerState<FitnessScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _syncOnOpen());
  }

  /// Syncs on open when this phone is already connected and the last sync is
  /// over an hour old.
  Future<void> _syncOnOpen() async {
    if (ref.read(healthAdapterProvider).platform == null) return;
    try {
      final id = await ref.read(healthDeviceIdProvider.future);
      final mine = (await ref.read(lifeApiProvider).healthConnections())
          .where((c) => c['deviceId'] == id && c['connected'] == true)
          .firstOrNull;
      if (mine == null) return;
      final last = mine['lastSyncAt'] == null
          ? null
          : DateTime.parse(mine['lastSyncAt']! as String);
      if (last != null &&
          DateTime.now().difference(last) < const Duration(hours: 1)) {
        return;
      }
      if (!mounted) return;
      await syncHealth(
        ref,
        (mine['types']! as List<Object?>).cast<String>().toSet(),
        days: 7,
      );
      ref.invalidate(fitnessOverviewProvider);
    } catch (_) {
      // A background refresh; the Health tab shows errors when run by hand.
    }
  }

  @override
  Widget build(BuildContext context) => DefaultTabController(
    length: 4,
    child: Scaffold(
      appBar: AppBar(
        title: const Text('Fitness'),
        bottom: const TabBar(
          tabs: [
            Tab(text: 'Today'),
            Tab(text: 'Food'),
            Tab(text: 'Body'),
            Tab(text: 'Health'),
          ],
        ),
      ),
      body: const TabBarView(children: [_Today(), _Food(), _Body(), _Health()]),
    ),
  );
}

class _Today extends ConsumerWidget {
  const _Today();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final overview = ref.watch(fitnessOverviewProvider);
    return switch (overview) {
      AsyncData(:final value) => RefreshIndicator(
        onRefresh: () => ref.refresh(fitnessOverviewProvider.future),
        child: _todayBody(context, ref, value),
      ),
      AsyncError() => const Center(child: Text("Couldn't load Fitness.")),
      _ => const Center(child: CircularProgressIndicator()),
    };
  }

  Widget _todayBody(BuildContext context, WidgetRef ref, Json o) {
    final theme = Theme.of(context);
    final today = o['today']! as Json;
    final profile = o['profile']! as Json;
    final intake = today['intake']! as Json;
    final targets = today['targets']! as Json;
    final workout = o['todayWorkout'] as Json?;
    final imperial = profile['units'] == 'imperial';
    Future<void> openWorkout(Json w) async {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => WorkoutScreen(
            workout: w,
            restSec: ((profile['restTimerSec'] as num?) ?? 90).toInt(),
          ),
        ),
      );
      ref.invalidate(fitnessOverviewProvider);
    }

    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      children: [
        Card(
          child: ListTile(
            key: const Key('fitness-today-workout'),
            leading: const Icon(Icons.fitness_center),
            title: Text(workout == null ? 'Rest day' : str(workout, 'name')),
            subtitle: Text(
              workout == null
                  ? 'Nothing planned today.'
                  : str(workout, 'status').replaceAll('_', ' '),
            ),
            trailing: workout == null
                ? TextButton(
                    key: const Key('fitness-quick-workout'),
                    onPressed: () async {
                      final w = await ref.read(lifeApiProvider).createWorkout({
                        'date': str(today, 'date'),
                        'name': 'Workout',
                      });
                      if (context.mounted) await openWorkout(w);
                    },
                    child: const Text('Start one'),
                  )
                : const Icon(Icons.chevron_right),
            onTap: workout == null ? null : () => openWorkout(workout),
          ),
        ),
        const SizedBox(height: SarvixSpacing.md),
        StatGrid(
          tiles: [
            StatTile(
              label: 'Steps',
              value: today['steps'] == null
                  ? '—'
                  : grouped(today['steps']! as num),
              note: 'Goal ${grouped(profile['stepGoal']! as num)}',
            ),
            StatTile(
              label: 'Calories',
              value: grouped(intake['kcal']! as num),
              note:
                  '${grouped(((targets['kcal']! as num) - (intake['kcal']! as num)).clamp(0, 100000))} kcal left',
            ),
            StatTile(
              label: 'Weight',
              value: formatWeight(
                today['weightKg'] as num?,
                imperial: imperial,
              ),
            ),
            StatTile(
              label: 'Water',
              value: '${grouped(today['waterMl']! as num)} ml',
              note: 'Goal ${grouped(targets['waterMl']! as num)} ml',
            ),
          ],
        ),
        const SizedBox(height: SarvixSpacing.lg),
        Text("Today's nutrition", style: theme.textTheme.titleMedium),
        for (final (k, label, unit) in [
          ('kcal', 'Calories', 'kcal'),
          ('protein', 'Protein', 'g'),
          ('carbs', 'Carbs', 'g'),
          ('fat', 'Fat', 'g'),
          ('fiber', 'Fiber', 'g'),
        ])
          Padding(
            padding: const EdgeInsets.only(top: SarvixSpacing.sm),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '$label  ${trimNum(roundJs((intake[k] as num?) ?? 0))} / ${trimNum(targets[k]! as num)} $unit',
                ),
                LinearProgressIndicator(
                  value: (targets[k]! as num) == 0
                      ? 0
                      : (((intake[k] as num?) ?? 0) / (targets[k]! as num))
                            .clamp(0, 1)
                            .toDouble(),
                ),
              ],
            ),
          ),
        const SizedBox(height: SarvixSpacing.lg),
        Text('Last 7 days', style: theme.textTheme.titleMedium),
        Table(
          columnWidths: const {0: FlexColumnWidth(2)},
          children: [
            const TableRow(
              children: [
                Text('Day'),
                Text('Steps'),
                Text('kcal'),
                Text('Sleep'),
              ],
            ),
            for (final d in jsonList(o['week']).reversed)
              TableRow(
                children: [
                  Text(friendlyDate(str(d, 'date'))),
                  Text(d['steps'] == null ? '—' : grouped(d['steps']! as num)),
                  Text(grouped((d['intake']! as Json)['kcal']! as num)),
                  Text(
                    d['sleepMin'] == null
                        ? '—'
                        : '${((d['sleepMin']! as num) / 60).toStringAsFixed(1)} h',
                  ),
                ],
              ),
          ],
        ),
        if (o['lastSync'] case final String at) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text(
            'Health data synced ${instantLabel(DateTime.parse(at).toLocal(), twelveHour: ref.watch(twelveHourProvider))}',
            style: theme.textTheme.bodySmall,
          ),
        ],
      ],
    );
  }
}

class _Food extends ConsumerStatefulWidget {
  const _Food();

  @override
  ConsumerState<_Food> createState() => _FoodState();
}

class _FoodState extends ConsumerState<_Food> {
  String _date = ymd(DateTime.now());

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final day = ref.watch(_foodDayProvider(_date));
    final profile =
        ref.watch(fitnessOverviewProvider).value?['profile'] as Json?;
    final meals = profile == null
        ? const [
            {'key': 'breakfast', 'name': 'Breakfast'},
            {'key': 'lunch', 'name': 'Lunch'},
            {'key': 'dinner', 'name': 'Dinner'},
            {'key': 'snacks', 'name': 'Snacks'},
          ]
        : jsonList(profile['meals']);
    void reload() {
      ref.invalidate(_foodDayProvider(_date));
      ref.invalidate(fitnessOverviewProvider);
    }

    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      children: [
        Row(
          children: [
            IconButton(
              tooltip: 'Previous day',
              icon: const Icon(Icons.chevron_left),
              onPressed: () => setState(() => _date = addDaysYmd(_date, -1)),
            ),
            Expanded(
              child: Text(
                friendlyDate(_date),
                textAlign: TextAlign.center,
                style: theme.textTheme.titleMedium,
              ),
            ),
            IconButton(
              tooltip: 'Next day',
              icon: const Icon(Icons.chevron_right),
              onPressed: () => setState(() => _date = addDaysYmd(_date, 1)),
            ),
          ],
        ),
        switch (day) {
          AsyncData(value: (final entries, final water)) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(() {
                final t = sumNutrients(
                  entries
                      .where((e) => e['planned'] != true)
                      .map((e) => e['nutrients']! as Json),
                );
                return '${trimNum(t['kcal']!)} kcal · protein ${trimNum(t['protein']!)} g · carbs ${trimNum(t['carbs']!)} g · fat ${trimNum(t['fat']!)} g';
              }(), key: const Key('food-day-total')),
              for (final m in meals) ...[
                const SizedBox(height: SarvixSpacing.md),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        str(m, 'name'),
                        style: theme.textTheme.titleSmall,
                      ),
                    ),
                    TextButton.icon(
                      key: Key('food-add-${m['key']}'),
                      icon: const Icon(Icons.add),
                      label: const Text('Add'),
                      onPressed: () async {
                        final added = await Navigator.of(context).push<bool>(
                          MaterialPageRoute(
                            builder: (_) => AddFoodScreen(
                              date: _date,
                              meal: str(m, 'key'),
                              mealName: str(m, 'name'),
                            ),
                          ),
                        );
                        if (added == true) reload();
                      },
                    ),
                  ],
                ),
                for (final e in entries.where((e) => e['meal'] == m['key']))
                  Dismissible(
                    key: ValueKey(e['id']),
                    direction: DismissDirection.endToStart,
                    background: Container(
                      color: theme.colorScheme.errorContainer,
                    ),
                    onDismissed: (_) async {
                      await ref
                          .read(lifeApiProvider)
                          .deleteFoodEntry(e['id']! as String);
                      reload();
                    },
                    child: ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(str(e, 'name')),
                      subtitle: Text(
                        '${trimNum(e['quantity']! as num)} ${e['servingLabel'] ?? e['unit']}',
                      ),
                      trailing: Text(
                        '${trimNum((e['nutrients']! as Json)['kcal']! as num)} kcal',
                      ),
                    ),
                  ),
              ],
              const SizedBox(height: SarvixSpacing.lg),
              Row(
                children: [
                  const Icon(Icons.water_drop_outlined),
                  const SizedBox(width: SarvixSpacing.sm),
                  Expanded(
                    child: Text(
                      'Water ${grouped(water.fold<num>(0, (a, w) => a + (w['ml']! as num)))} ml',
                      key: const Key('water-total'),
                    ),
                  ),
                  for (final ml in [250, 500])
                    TextButton(
                      key: Key('water-$ml'),
                      onPressed: () async {
                        await ref.read(lifeApiProvider).addWater(_date, ml);
                        reload();
                      },
                      child: Text('+$ml ml'),
                    ),
                ],
              ),
            ],
          ),
          AsyncError() => const Text("Couldn't load this day."),
          _ => const LinearProgressIndicator(),
        },
      ],
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entries = ref.watch(_bodyProvider);
    final profile =
        ref.watch(fitnessOverviewProvider).value?['profile'] as Json?;
    final imperial = profile?['units'] == 'imperial';
    return Scaffold(
      floatingActionButton: FloatingActionButton(
        key: const Key('body-add'),
        tooltip: 'Add entry',
        onPressed: () async {
          final added = await showModalBottomSheet<bool>(
            context: context,
            isScrollControlled: true,
            builder: (_) => const _BodySheet(),
          );
          if (added == true) {
            ref.invalidate(_bodyProvider);
            ref.invalidate(fitnessOverviewProvider);
          }
        },
        child: const Icon(Icons.add),
      ),
      body: switch (entries) {
        AsyncData(:final value) => () {
          final list = [...value]
            ..sort((a, b) => str(b, 'date').compareTo(str(a, 'date')));
          final latest = list.where((e) => e['weightKg'] != null).firstOrNull;
          final height =
              (profile?['heightCm'] as num?) ??
              list
                  .map((e) => e['heightCm'] as num?)
                  .whereType<num>()
                  .firstOrNull;
          final b = bmi(latest?['weightKg'] as num?, height);
          return ListView(
            padding: const EdgeInsets.all(SarvixSpacing.lg),
            children: [
              StatGrid(
                tiles: [
                  StatTile(
                    label: 'Weight',
                    value: formatWeight(
                      latest?['weightKg'] as num?,
                      imperial: imperial,
                    ),
                  ),
                  StatTile(
                    label: 'BMI',
                    value: b == null ? '—' : trimNum(b),
                    note: b == null
                        ? 'Add your height in Settings'
                        : bmiBand(b),
                  ),
                ],
              ),
              const SizedBox(height: SarvixSpacing.md),
              if (list.isEmpty) const Text('No entries yet.'),
              for (final e in list)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(friendlyDate(str(e, 'date'))),
                  subtitle: Text(
                    [
                      if (e['weightKg'] case final num w)
                        formatWeight(w, imperial: imperial),
                      if (e['bodyFatPct'] case final num f)
                        '${trimNum(f)}% body fat',
                      for (final m
                          in (e['measurements'] as Json? ?? const {}).entries)
                        '${m.key} ${trimNum(m.value! as num)} cm',
                    ].join(' · '),
                  ),
                  trailing: str(e, 'source') == 'manual'
                      ? null
                      : const Icon(Icons.sync, size: 16),
                ),
            ],
          );
        }(),
        AsyncError() => const Center(
          child: Text("Couldn't load body entries."),
        ),
        _ => const Center(child: CircularProgressIndicator()),
      },
    );
  }
}

class _BodySheet extends ConsumerStatefulWidget {
  const _BodySheet();

  @override
  ConsumerState<_BodySheet> createState() => _BodySheetState();
}

class _BodySheetState extends ConsumerState<_BodySheet> {
  final _weight = TextEditingController();
  final _fat = TextEditingController();
  final _waist = TextEditingController();
  String _date = ymd(DateTime.now());

  @override
  void dispose() {
    _weight.dispose();
    _fat.dispose();
    _waist.dispose();
    super.dispose();
  }

  num? _n(TextEditingController c) => num.tryParse(c.text.replaceAll(',', '.'));

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(
      left: SarvixSpacing.lg,
      right: SarvixSpacing.lg,
      top: SarvixSpacing.lg,
      bottom: MediaQuery.viewInsetsOf(context).bottom + SarvixSpacing.lg,
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Body entry', style: Theme.of(context).textTheme.titleLarge),
        DateField(
          label: 'Date',
          value: _date,
          onChanged: (v) => setState(() => _date = v!),
        ),
        TextField(
          key: const Key('body-weight'),
          controller: _weight,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(labelText: 'Weight (kg)'),
        ),
        TextField(
          controller: _fat,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(labelText: 'Body fat (%)'),
        ),
        TextField(
          controller: _waist,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(labelText: 'Waist (cm)'),
        ),
        const SizedBox(height: SarvixSpacing.lg),
        FilledButton(
          key: const Key('body-save'),
          onPressed: () async {
            if (_n(_weight) == null && _n(_fat) == null && _n(_waist) == null) {
              return;
            }
            try {
              await ref.read(lifeApiProvider).addBodyEntry({
                'date': _date,
                'weightKg': _n(_weight),
                'bodyFatPct': _n(_fat),
                if (_n(_waist) case final w?) 'measurements': {'waist': w},
              });
              if (context.mounted) Navigator.of(context).pop(true);
            } catch (e) {
              if (context.mounted) showError(context, e);
            }
          },
          child: const Text('Save'),
        ),
      ],
    ),
  );
}

class _Health extends ConsumerStatefulWidget {
  const _Health();

  @override
  ConsumerState<_Health> createState() => _HealthState();
}

class _HealthState extends ConsumerState<_Health> {
  final _types = {for (final (k, _) in healthTypes) k};
  bool _busy = false;
  String? _result;

  Future<void> _sync() async {
    setState(() {
      _busy = true;
      _result = null;
    });
    try {
      final allowed = await ref.read(healthAdapterProvider).authorize(_types);
      if (!allowed) {
        setState(
          () => _result = 'Access was not allowed. You can allow it in the phone\'s health settings.',
        );
        return;
      }
      final r = await syncHealth(ref, _types);
      setState(
        () => _result =
            'Synced ${r['days']} days, ${r['workouts']} workouts and ${r['body']} body entries.',
      );
      ref.invalidate(_connectionsProvider);
      ref.invalidate(fitnessOverviewProvider);
      ref.invalidate(_bodyProvider);
    } catch (e) {
      setState(() => _result = "Couldn't sync. Try again.");
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final platform = ref.watch(healthAdapterProvider).platform;
    final connections = ref.watch(_connectionsProvider).value ?? const [];
    final name = platform == 'apple_health' ? 'Apple Health' : 'Health Connect';
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      children: [
        if (platform == null)
          const Text(
            'Health sync needs the Sarvix app on an iPhone (Apple Health) or an Android phone (Health Connect).',
          )
        else ...[
          Text(
            'Sarvix reads from $name and never writes to it. Watches and rings that sync with $name (Apple Watch, Fitbit, Pixel Watch, Samsung, Oura, WHOOP, Garmin) come through it.',
          ),
          const SizedBox(height: SarvixSpacing.md),
          Text('What to share', style: theme.textTheme.titleSmall),
          for (final (k, label) in healthTypes)
            CheckboxListTile(
              key: Key('health-type-$k'),
              dense: true,
              contentPadding: EdgeInsets.zero,
              value: _types.contains(k),
              title: Text(label),
              onChanged: (v) =>
                  setState(() => v == true ? _types.add(k) : _types.remove(k)),
            ),
          FilledButton.icon(
            key: const Key('health-sync'),
            icon: const Icon(Icons.sync),
            label: Text('Connect and sync $name'),
            onPressed: _busy || _types.isEmpty ? null : _sync,
          ),
          if (_busy) const LinearProgressIndicator(),
          if (_result != null)
            Padding(
              padding: const EdgeInsets.only(top: SarvixSpacing.sm),
              child: Text(_result!, key: const Key('health-result')),
            ),
        ],
        const SizedBox(height: SarvixSpacing.lg),
        Text('Connected devices', style: theme.textTheme.titleMedium),
        if (connections.isEmpty) const Text('None yet.'),
        for (final c in connections)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(SarvixSpacing.md),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    c['platform'] == 'apple_health'
                        ? 'Apple Health'
                        : 'Health Connect',
                    style: theme.textTheme.titleSmall,
                  ),
                  Text(
                    c['connected'] == true
                        ? (c['lastSyncAt'] == null
                              ? 'Not synced yet'
                              : 'Last sync ${instantLabel(DateTime.parse(c['lastSyncAt']! as String).toLocal(), twelveHour: ref.watch(twelveHourProvider))}')
                        : 'Disconnected',
                  ),
                  Text(
                    '${(c['types']! as List<Object?>).length} types shared · ${jsonList(c['history']).length} syncs',
                    style: theme.textTheme.bodySmall,
                  ),
                  if (c['connected'] == true)
                    Wrap(
                      spacing: SarvixSpacing.sm,
                      children: [
                        TextButton(
                          onPressed: () async {
                            await ref
                                .read(lifeApiProvider)
                                .disconnectHealth(c['deviceId']! as String);
                            ref.invalidate(_connectionsProvider);
                          },
                          child: const Text('Disconnect'),
                        ),
                        TextButton(
                          onPressed: () async {
                            final ok = await showDialog<bool>(
                              context: context,
                              builder: (d) => AlertDialog(
                                title: const Text('Disconnect and delete?'),
                                content: const Text(
                                  "Everything this device synced is deleted from Sarvix. Your phone's health data is not touched.",
                                ),
                                actions: [
                                  TextButton(
                                    onPressed: () => Navigator.pop(d, false),
                                    child: const Text('Cancel'),
                                  ),
                                  FilledButton(
                                    onPressed: () => Navigator.pop(d, true),
                                    child: const Text('Delete'),
                                  ),
                                ],
                              ),
                            );
                            if (ok != true) return;
                            await ref
                                .read(lifeApiProvider)
                                .disconnectHealth(
                                  c['deviceId']! as String,
                                  purge: true,
                                );
                            ref.invalidate(_connectionsProvider);
                            ref.invalidate(fitnessOverviewProvider);
                          },
                          child: const Text('Disconnect and delete data'),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}
