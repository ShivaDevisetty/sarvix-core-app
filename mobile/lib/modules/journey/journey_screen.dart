import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/life.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/life_widgets.dart';
import '../productivity/format.dart';
import 'logic.dart';
import 'realm.g.dart';

final _realm = jsonDecode(realmJson) as Json;

final realmSvgProvider = FutureProvider<String>(
  (ref) => rootBundle.loadString('assets/realm.svg'),
);

String _label(List<(String, String)> options, Object? key) =>
    options.where((o) => o.$1 == key).firstOrNull?.$2 ?? '$key';

/// My Journey: your past, present and future on the Living Realm, with the
/// timeline and goals. Personal only: nothing here is public or shared.
class JourneyScreen extends ConsumerWidget {
  const JourneyScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final overview = ref.watch(journeyOverviewProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('My Journey'),
        actions: [
          IconButton(
            key: const Key('journey-new-goal'),
            tooltip: 'New goal',
            icon: const Icon(Icons.track_changes),
            onPressed: () => openGoal(context, ref, const {}),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('journey-add-milestone'),
        icon: const Icon(Icons.add),
        label: const Text('Add milestone'),
        onPressed: () => openMilestone(context, ref, const {}),
      ),
      body: switch (overview) {
        AsyncData(:final value) => RefreshIndicator(
          onRefresh: () => ref.refresh(journeyOverviewProvider.future),
          child: _Body(o: value),
        ),
        AsyncError() => const Center(child: Text("Couldn't load My Journey.")),
        _ => const Center(child: CircularProgressIndicator()),
      },
    );
  }
}

Future<void> openMilestone(BuildContext context, WidgetRef ref, Json m) async {
  final saved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    builder: (_) => MilestoneSheet(milestone: m),
  );
  if (saved == true) ref.invalidate(journeyOverviewProvider);
}

Future<void> openGoal(BuildContext context, WidgetRef ref, Json g) async {
  await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    builder: (_) => GoalSheet(goal: g),
  );
  ref.invalidate(journeyOverviewProvider);
}

class _Body extends ConsumerWidget {
  const _Body({required this.o});
  final Json o;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final counts = o['counts']! as Json;
    final milestones = jsonList(o['milestones']);
    final goals = jsonList(o['goals']);
    final active = goals.where(
      (g) => g['status'] != 'done' && g['status'] != 'dropped',
    );
    final appearance = str(o['prefs']! as Json, 'appearance', 'auto');
    final timeline = [...milestones]
      ..sort(
        (a, b) =>
            str(b, 'startDate', '0000').compareTo(str(a, 'startDate', '0000')),
      );
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        96,
      ),
      children: [
        StatGrid(
          tiles: [
            StatTile(
              label: 'Behind you',
              value: '${counts['past']}',
              note: 'past milestones',
            ),
            StatTile(
              label: 'Now',
              value: '${counts['present']}',
              note: 'ongoing',
            ),
            StatTile(
              label: 'Ahead',
              value: '${counts['future']}',
              note: 'planned',
            ),
            StatTile(
              label: 'Goals done',
              value: '${counts['done']} of ${counts['goals']}',
            ),
          ],
        ),
        const SizedBox(height: SarvixSpacing.lg),
        Text('The Realm', style: theme.textTheme.titleMedium),
        const SizedBox(height: SarvixSpacing.sm),
        Realm(
          counts: (o['landmarks']! as Json).cast<String, num>(),
          palette: paletteFor(appearance, DateTime.now()),
          onSelect: (id) => _landmark(context, ref, id, milestones, goals),
        ),
        const SizedBox(height: SarvixSpacing.lg),
        Text('Goals in progress', style: theme.textTheme.titleMedium),
        if (active.isEmpty) const Text('No active goals.'),
        for (final g in active)
          Card(
            child: ListTile(
              title: Text(str(g, 'title')),
              subtitle: Padding(
                padding: const EdgeInsets.only(top: SarvixSpacing.xs),
                child: LinearProgressIndicator(value: goalProgress(g) / 100),
              ),
              trailing: Text('${goalProgress(g)}%'),
              onTap: () => openGoal(context, ref, g),
            ),
          ),
        const SizedBox(height: SarvixSpacing.lg),
        Text('Timeline', style: theme.textTheme.titleMedium),
        if (timeline.isEmpty) const Text('Add your first milestone.'),
        for (final m in timeline)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.flag_outlined),
            title: Text(str(m, 'title')),
            subtitle: Text(
              [
                _label(milestoneKinds, m['kind']),
                if (m['startDate'] case final String d) friendlyDate(d),
                str(m, 'status'),
              ].join(' · '),
            ),
            onTap: () => openMilestone(context, ref, m),
          ),
        const SizedBox(height: SarvixSpacing.lg),
        Text(
          'My Journey is private to you. Nothing here is public or shared.',
          style: theme.textTheme.bodySmall,
        ),
      ],
    );
  }

  void _landmark(
    BuildContext context,
    WidgetRef ref,
    String id,
    List<Json> milestones,
    List<Json> goals,
  ) {
    final l = jsonList(_realm['landmarks']).firstWhere((x) => x['id'] == id);
    final here = milestones.where((m) => landmarkOf(m) == id).toList();
    showModalBottomSheet<void>(
      context: context,
      builder: (c) => ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        children: [
          Text(str(l, 'name'), style: Theme.of(c).textTheme.titleLarge),
          Text(str(l, 'text')),
          const SizedBox(height: SarvixSpacing.md),
          if (here.isEmpty) const Text('Nothing here yet.'),
          for (final m in here)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(str(m, 'title')),
              subtitle: Text(_label(milestoneKinds, m['kind'])),
              onTap: () {
                Navigator.pop(c);
                openMilestone(context, ref, m);
              },
            ),
        ],
      ),
    );
  }
}

/// The Living Realm: an original illustrated island (contract/realm.svg).
/// Each landmark is a button with a count badge, so it reads without colour.
class Realm extends ConsumerWidget {
  const Realm({
    super.key,
    required this.counts,
    required this.palette,
    required this.onSelect,
  });
  final Map<String, num> counts;
  final String palette;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final svg = ref.watch(realmSvgProvider).value;
    final landmarks = jsonList(_realm['landmarks']);
    final w = (_realm['width']! as num).toDouble();
    final h = (_realm['height']! as num).toDouble();
    final colours =
        ((_realm['palettes']! as Json)[palette] as Json? ?? const {})
            .cast<String, String>();
    final theme = Theme.of(context);
    return AspectRatio(
      aspectRatio: w / h,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(SarvixRadius.lg),
        child: LayoutBuilder(
          builder: (context, box) {
            final k = box.maxWidth / w;
            return Stack(
              children: [
                Positioned.fill(
                  child: svg == null
                      ? ColoredBox(color: theme.colorScheme.surfaceContainerLow)
                      : ExcludeSemantics(
                          child: SvgPicture.string(
                            themedSvg(svg, colours),
                            fit: BoxFit.fill,
                          ),
                        ),
                ),
                Positioned.fill(
                  child: CustomMultiChildLayout(
                    delegate: _LandmarkLayout([
                      for (final l in landmarks)
                        (
                          l['id']! as String,
                          Offset(
                            (l['x']! as num) * k,
                            ((l['y']! as num) + (l['r']! as num) * 0.55) * k,
                          ),
                        ),
                    ]),
                    children: [
                      for (final l in landmarks)
                        LayoutId(
                          id: l['id']! as String,
                          child: Semantics(
                            button: true,
                            label:
                                '${l['name']}: ${counts[l['id']] ?? 0} milestones. ${l['text']}',
                            excludeSemantics: true,
                            child: ActionChip(
                              key: Key('realm-${l['id']}'),
                              visualDensity: VisualDensity.compact,
                              materialTapTargetSize:
                                  MaterialTapTargetSize.shrinkWrap,
                              padding: EdgeInsets.zero,
                              labelStyle: theme.textTheme.labelMedium,
                              label: Text(
                                '${l['name']}  ${counts[l['id']] ?? 0}',
                              ),
                              onPressed: () => onSelect(l['id']! as String),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Centres each label on its landmark, inside the map. A label that would
/// cover one already placed moves to the nearest free spot.
class _LandmarkLayout extends MultiChildLayoutDelegate {
  _LandmarkLayout(this.anchors);
  final List<(String, Offset)> anchors;

  /// Moves to try, nearest first.
  static final _moves = [
    for (var x = -96; x <= 96; x += 4)
      for (var y = -96; y <= 96; y += 4) Offset(x.toDouble(), y.toDouble()),
  ]..sort((a, b) => a.distanceSquared.compareTo(b.distanceSquared));

  @override
  void performLayout(Size size) {
    const gap = 3.0;
    final placed = <Rect>[];
    for (final (id, at) in anchors) {
      final s = layoutChild(id, BoxConstraints.loose(size));
      double inside(double v, double max) => v.clamp(gap, math.max(gap, max));
      Rect moved(Offset by) =>
          Offset(
            inside(at.dx - s.width / 2 + by.dx, size.width - s.width - gap),
            inside(at.dy - s.height / 2 + by.dy, size.height - s.height - gap),
          ) &
          s;
      final rect = _moves
          .map(moved)
          .firstWhere(
            (r) => !placed.any(r.inflate(gap - 1).overlaps),
            orElse: () => moved(Offset.zero),
          );
      placed.add(rect);
      positionChild(id, rect.topLeft);
    }
  }

  @override
  bool shouldRelayout(_LandmarkLayout old) => true;
}

/// Add or edit a milestone. Certifications can remind before they expire.
class MilestoneSheet extends ConsumerStatefulWidget {
  const MilestoneSheet({super.key, required this.milestone});
  final Json milestone;

  @override
  ConsumerState<MilestoneSheet> createState() => _MilestoneSheetState();
}

class _MilestoneSheetState extends ConsumerState<MilestoneSheet> {
  late final Json _m = {
    'kind': 'achievement',
    'status': 'past',
    ...widget.milestone,
  };
  late final _title = TextEditingController(text: str(_m, 'title'));
  late final _org = TextEditingController(text: str(_m, 'organisation'));
  late final _place = TextEditingController(text: str(_m, 'location'));
  late final _about = TextEditingController(text: str(_m, 'description'));
  String? _error;

  bool get _editing => _m['id'] != null;

  @override
  void dispose() {
    for (final c in [_title, _org, _place, _about]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (_title.text.trim().isEmpty) {
      return setState(() => _error = 'Give it a title.');
    }
    final body = {
      'kind': _m['kind'],
      'title': _title.text.trim(),
      'status': _m['status'],
      'startDate': _m['startDate'],
      'endDate': _m['endDate'],
      'organisation': _org.text.trim(),
      'location': _place.text.trim(),
      'description': _about.text,
      if (_m['kind'] == 'certification') ...{
        'expiryDate': _m['expiryDate'],
        'remind': _m['remind'] == true,
      },
    };
    try {
      final api = ref.read(lifeApiProvider);
      if (_editing) {
        await api.updateMilestone(_m['id']! as String, body);
      } else {
        await api.createMilestone(body);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(
      left: SarvixSpacing.lg,
      right: SarvixSpacing.lg,
      top: SarvixSpacing.lg,
      bottom: MediaQuery.viewInsetsOf(context).bottom + SarvixSpacing.lg,
    ),
    child: SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            _editing ? 'Milestone' : 'Add milestone',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          if (_error != null)
            Text(
              _error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          DropdownButtonFormField<String>(
            key: const Key('milestone-kind'),
            initialValue: str(_m, 'kind'),
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Kind'),
            items: [
              for (final (k, l) in milestoneKinds)
                DropdownMenuItem(value: k, child: Text(l)),
            ],
            onChanged: (v) => setState(() => _m['kind'] = v),
          ),
          TextField(
            key: const Key('milestone-title'),
            controller: _title,
            decoration: const InputDecoration(labelText: 'Title'),
          ),
          DropdownButtonFormField<String>(
            initialValue: str(_m, 'status'),
            decoration: const InputDecoration(labelText: 'When'),
            items: const [
              DropdownMenuItem(value: 'past', child: Text('Past')),
              DropdownMenuItem(value: 'present', child: Text('Now')),
              DropdownMenuItem(value: 'future', child: Text('Future')),
            ],
            onChanged: (v) => setState(() => _m['status'] = v),
          ),
          DateField(
            label: 'Date',
            value: _m['startDate'] as String?,
            clearable: true,
            onChanged: (v) => setState(() => _m['startDate'] = v),
          ),
          DateField(
            label: 'Until',
            value: _m['endDate'] as String?,
            clearable: true,
            onChanged: (v) => setState(() => _m['endDate'] = v),
          ),
          TextField(
            controller: _org,
            decoration: const InputDecoration(labelText: 'Organisation'),
          ),
          TextField(
            controller: _place,
            decoration: const InputDecoration(labelText: 'Where'),
          ),
          if (_m['kind'] == 'certification') ...[
            DateField(
              label: 'Expires',
              value: _m['expiryDate'] as String?,
              clearable: true,
              onChanged: (v) => setState(() => _m['expiryDate'] = v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: _m['remind'] == true,
              title: const Text('Remind me before it expires'),
              onChanged: (v) => setState(() => _m['remind'] = v),
            ),
          ],
          TextField(
            controller: _about,
            maxLines: 4,
            minLines: 1,
            decoration: const InputDecoration(labelText: 'About'),
          ),
          const SizedBox(height: SarvixSpacing.lg),
          Row(
            children: [
              if (_editing)
                TextButton(
                  onPressed: () async {
                    await ref
                        .read(lifeApiProvider)
                        .deleteMilestone(_m['id']! as String);
                    if (context.mounted) Navigator.of(context).pop(true);
                  },
                  child: const Text('Delete'),
                ),
              const Spacer(),
              FilledButton(
                key: const Key('milestone-save'),
                onPressed: _save,
                child: const Text('Save'),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}

/// A goal with steps; a step can become a To-Do task.
class GoalSheet extends ConsumerStatefulWidget {
  const GoalSheet({super.key, required this.goal});
  final Json goal;

  @override
  ConsumerState<GoalSheet> createState() => _GoalSheetState();
}

class _GoalSheetState extends ConsumerState<GoalSheet> {
  late Json _g = {
    'category': 'personal',
    'status': 'planned',
    'steps': <Json>[],
    ...widget.goal,
  };
  late final _title = TextEditingController(text: str(_g, 'title'));
  final _step = TextEditingController();
  int _seq = 0;

  bool get _saved => _g['id'] != null;
  List<Json> get _steps => jsonList(_g['steps']);

  @override
  void dispose() {
    _title.dispose();
    _step.dispose();
    super.dispose();
  }

  Json get _body => {
    'category': _g['category'],
    'title': _title.text.trim(),
    'status': _g['status'],
    'targetDate': _g['targetDate'],
    'steps': _steps,
  };

  /// Saves and keeps the sheet open, so steps can become tasks right away.
  Future<bool> _save() async {
    if (_title.text.trim().isEmpty) return false;
    try {
      final api = ref.read(lifeApiProvider);
      final g = _saved
          ? await api.updateGoal(_g['id']! as String, _body)
          : await api.createGoal(_body);
      if (mounted) setState(() => _g = g);
      return true;
    } catch (e) {
      if (mounted) showError(context, e);
      return false;
    }
  }

  Future<void> _toTask(Json step) async {
    if (!await _save()) return;
    try {
      final g = await ref
          .read(lifeApiProvider)
          .goalStepToTask(_g['id']! as String, step['id']! as String);
      if (mounted) setState(() => _g = g);
    } catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(
      left: SarvixSpacing.lg,
      right: SarvixSpacing.lg,
      top: SarvixSpacing.lg,
      bottom: MediaQuery.viewInsetsOf(context).bottom + SarvixSpacing.lg,
    ),
    child: SingleChildScrollView(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            _saved ? 'Goal' : 'New goal',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          TextField(
            key: const Key('goal-title'),
            controller: _title,
            decoration: const InputDecoration(labelText: 'Goal'),
          ),
          DropdownButtonFormField<String>(
            initialValue: str(_g, 'category'),
            decoration: const InputDecoration(labelText: 'Area'),
            items: [
              for (final (k, l) in goalCategories)
                DropdownMenuItem(value: k, child: Text(l)),
            ],
            onChanged: (v) => setState(() => _g['category'] = v),
          ),
          DropdownButtonFormField<String>(
            initialValue: str(_g, 'status'),
            decoration: const InputDecoration(labelText: 'Status'),
            items: const [
              DropdownMenuItem(value: 'dream', child: Text('Dream')),
              DropdownMenuItem(value: 'planned', child: Text('Planned')),
              DropdownMenuItem(
                value: 'in_progress',
                child: Text('In progress'),
              ),
              DropdownMenuItem(value: 'done', child: Text('Done')),
              DropdownMenuItem(value: 'dropped', child: Text('Dropped')),
            ],
            onChanged: (v) => setState(() => _g['status'] = v),
          ),
          DateField(
            label: 'Target date',
            value: _g['targetDate'] as String?,
            clearable: true,
            onChanged: (v) => setState(() => _g['targetDate'] = v),
          ),
          const SizedBox(height: SarvixSpacing.md),
          Text(
            'Steps · ${goalProgress(_g)}%',
            style: Theme.of(context).textTheme.titleSmall,
          ),
          for (final s in _steps)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              value: s['done'] == true,
              title: Text(str(s, 'text')),
              onChanged: (v) => setState(
                () => _g['steps'] = [
                  for (final x in _steps)
                    x['id'] == s['id'] ? {...x, 'done': v} : x,
                ],
              ),
              secondary: s['taskId'] != null
                  ? const Chip(label: Text('Task'))
                  : TextButton(
                      key: Key('goal-step-task-${s['id']}'),
                      onPressed: () => _toTask(s),
                      child: const Text('Make a task'),
                    ),
            ),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const Key('goal-step'),
                  controller: _step,
                  decoration: const InputDecoration(hintText: 'Add a step'),
                ),
              ),
              TextButton(
                key: const Key('goal-step-add'),
                onPressed: () {
                  final text = _step.text.trim();
                  if (text.isEmpty) return;
                  setState(() {
                    _g['steps'] = [
                      ..._steps,
                      {
                        'id':
                            's${DateTime.now().millisecondsSinceEpoch}${_seq++}',
                        'text': text,
                        'done': false,
                      },
                    ];
                    _step.clear();
                  });
                },
                child: const Text('Add'),
              ),
            ],
          ),
          const SizedBox(height: SarvixSpacing.lg),
          FilledButton(
            key: const Key('goal-save'),
            onPressed: () async {
              if (await _save() && context.mounted) {
                Navigator.of(context).pop(true);
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    ),
  );
}
