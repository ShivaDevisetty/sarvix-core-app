import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/life.dart';
import '../../theme/tokens.g.dart';
import '../productivity/format.dart';
import 'barcode.dart';
import 'logic.dart';

/// Find a food (your foods, Open Food Facts, USDA), scan its barcode, or
/// quick-add calories, then log a portion to [meal] on [date].
class AddFoodScreen extends ConsumerStatefulWidget {
  const AddFoodScreen({
    super.key,
    required this.date,
    required this.meal,
    required this.mealName,
  });
  final String date;
  final String meal;
  final String mealName;

  @override
  ConsumerState<AddFoodScreen> createState() => _AddFoodScreenState();
}

class _AddFoodScreenState extends ConsumerState<AddFoodScreen> {
  final _query = TextEditingController();
  Timer? _debounce;
  List<Json>? _foods;
  List<Json> _sources = const [];
  String? _note;
  bool _busy = false;

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    super.dispose();
  }

  void _changed(String q) {
    _debounce?.cancel();
    if (q.trim().length < 2) return setState(() => _foods = null);
    _debounce = Timer(
      const Duration(milliseconds: 350),
      () => _search(q.trim()),
    );
  }

  Future<void> _search(String q) async {
    setState(() => _busy = true);
    try {
      final (foods, sources) = await ref.read(lifeApiProvider).searchFoods(q);
      if (!mounted || _query.text.trim() != q) return;
      setState(() {
        _foods = foods;
        _sources = sources;
      });
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _scan() async {
    final code = await ref.read(barcodeScanProvider)(context);
    if (code == null || !mounted) return;
    setState(() {
      _busy = true;
      _note = null;
    });
    try {
      final food = await ref.read(lifeApiProvider).barcode(code);
      if (!mounted) return;
      setState(() {
        _busy = false;
        if (food == null) {
          _note =
              'No food found for barcode $code. Search by name or quick add.';
        }
      });
      if (food != null) await _portion(food);
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        showError(context, e);
      }
    }
  }

  Future<void> _portion(Json food) async {
    final logged = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) =>
          PortionSheet(food: food, date: widget.date, meal: widget.meal),
    );
    if (logged == true && mounted) Navigator.of(context).pop(true);
  }

  Future<void> _quickAdd() async {
    final logged = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => QuickAddSheet(date: widget.date, meal: widget.meal),
    );
    if (logged == true && mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final failed = _sources
        .where((s) => s['ok'] == false)
        .map((s) => s['source'] == 'off' ? 'Open Food Facts' : 'USDA');
    return Scaffold(
      appBar: AppBar(title: Text('Add to ${widget.mealName}')),
      body: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        children: [
          TextField(
            key: const Key('food-search'),
            controller: _query,
            autofocus: true,
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              hintText: 'Search foods',
            ),
            onChanged: _changed,
          ),
          const SizedBox(height: SarvixSpacing.sm),
          Wrap(
            spacing: SarvixSpacing.sm,
            children: [
              OutlinedButton.icon(
                key: const Key('food-scan'),
                icon: const Icon(Icons.qr_code_scanner),
                label: const Text('Scan barcode'),
                onPressed: _busy ? null : _scan,
              ),
              OutlinedButton.icon(
                key: const Key('food-quick-add'),
                icon: const Icon(Icons.bolt),
                label: const Text('Quick add'),
                onPressed: _quickAdd,
              ),
            ],
          ),
          if (_busy) const LinearProgressIndicator(),
          if (_note != null)
            Padding(
              padding: const EdgeInsets.only(top: SarvixSpacing.sm),
              child: Text(_note!),
            ),
          if (failed.isNotEmpty)
            Text(
              '${failed.join(' and ')} didn\'t answer; showing what we have.',
              style: theme.textTheme.bodySmall,
            ),
          if (_foods case final foods?) ...[
            if (foods.isEmpty)
              const Padding(
                padding: EdgeInsets.all(SarvixSpacing.lg),
                child: Text('No foods found.'),
              ),
            for (final f in foods)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(str(f, 'name')),
                subtitle: Text(
                  [
                    if (str(f, 'brand').isNotEmpty) str(f, 'brand'),
                    '${trimNum((f['per100']! as Json)['kcal']! as num)} kcal / 100 ${f['liquid'] == true ? 'ml' : 'g'}',
                    if (f['attribution'] case final String a) a,
                  ].join(' · '),
                ),
                onTap: () => _portion(f),
              ),
          ],
        ],
      ),
    );
  }
}

/// Choose how much; the nutrients shown are what gets logged.
class PortionSheet extends ConsumerStatefulWidget {
  const PortionSheet({
    super.key,
    required this.food,
    required this.date,
    required this.meal,
  });
  final Json food;
  final String date;
  final String meal;

  @override
  ConsumerState<PortionSheet> createState() => _PortionSheetState();
}

class _PortionSheetState extends ConsumerState<PortionSheet> {
  late final List<Json> _servings = jsonList(widget.food['servings']);
  late String _unit = _servings.isEmpty ? 'g' : 'serving';
  late Json? _serving = _servings.firstOrNull;
  late final _qty = TextEditingController(
    text: _servings.isEmpty ? '100' : '1',
  );

  @override
  void dispose() {
    _qty.dispose();
    super.dispose();
  }

  double? get _quantity {
    final q = double.tryParse(_qty.text.replaceAll(',', '.'));
    return q == null || q <= 0 ? null : q;
  }

  @override
  Widget build(BuildContext context) {
    final q = _quantity;
    final grams = q == null
        ? null
        : toGrams(q, _unit, _serving?['grams'] as num?);
    final n = grams == null
        ? null
        : scaleNutrients(widget.food['per100']! as Json, grams);
    return Padding(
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
          Text(
            str(widget.food, 'name'),
            style: Theme.of(context).textTheme.titleLarge,
          ),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const Key('portion-qty'),
                  controller: _qty,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(labelText: 'Amount'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
              const SizedBox(width: SarvixSpacing.sm),
              Expanded(
                child: DropdownButtonFormField<String>(
                  initialValue: _unit == 'serving'
                      ? 'serving:${_serving?['label']}'
                      : _unit,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Unit'),
                  items: [
                    for (final s in _servings)
                      DropdownMenuItem(
                        value: 'serving:${s['label']}',
                        child: Text(
                          '${s['label']} (${trimNum(s['grams']! as num)} g)',
                        ),
                      ),
                    DropdownMenuItem(
                      value: 'g',
                      child: Text(widget.food['liquid'] == true ? 'ml' : 'g'),
                    ),
                    const DropdownMenuItem(value: 'oz', child: Text('oz')),
                  ],
                  onChanged: (v) => setState(() {
                    if (v!.startsWith('serving:')) {
                      _unit = 'serving';
                      _serving = _servings.firstWhere(
                        (s) => 'serving:${s['label']}' == v,
                      );
                    } else {
                      _unit = v == 'g' && widget.food['liquid'] == true
                          ? 'ml'
                          : v;
                    }
                  }),
                ),
              ),
            ],
          ),
          const SizedBox(height: SarvixSpacing.md),
          if (n != null)
            Text(
              '${trimNum(n['kcal']!)} kcal · protein ${trimNum(n['protein']!)} g · carbs ${trimNum(n['carbs']!)} g · fat ${trimNum(n['fat']!)} g',
              key: const Key('portion-preview'),
            ),
          const SizedBox(height: SarvixSpacing.lg),
          FilledButton(
            key: const Key('portion-log'),
            onPressed: n == null
                ? null
                : () async {
                    try {
                      await ref.read(lifeApiProvider).addFoodEntry({
                        'date': widget.date,
                        'meal': widget.meal,
                        'foodId': widget.food['id'],
                        'name': str(widget.food, 'name'),
                        'quantity': q,
                        'unit': _unit,
                        if (_unit == 'serving')
                          'servingLabel': _serving?['label'],
                        'grams': roundJs(grams!),
                        'nutrients': n,
                      });
                      if (context.mounted) Navigator.of(context).pop(true);
                    } catch (e) {
                      if (context.mounted) showError(context, e);
                    }
                  },
            child: const Text('Log it'),
          ),
        ],
      ),
    );
  }
}

/// Calories and, if known, macros, without a food.
class QuickAddSheet extends ConsumerStatefulWidget {
  const QuickAddSheet({super.key, required this.date, required this.meal});
  final String date;
  final String meal;

  @override
  ConsumerState<QuickAddSheet> createState() => _QuickAddSheetState();
}

class _QuickAddSheetState extends ConsumerState<QuickAddSheet> {
  final _name = TextEditingController(text: 'Quick add');
  final _fields = {
    for (final k in nutrientKeys.take(4)) k: TextEditingController(),
  };

  @override
  void dispose() {
    _name.dispose();
    for (final c in _fields.values) {
      c.dispose();
    }
    super.dispose();
  }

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
        Text('Quick add', style: Theme.of(context).textTheme.titleLarge),
        TextField(
          controller: _name,
          decoration: const InputDecoration(labelText: 'Name'),
        ),
        for (final e in _fields.entries)
          TextField(
            key: Key('quick-${e.key}'),
            controller: e.value,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: e.key == 'kcal'
                  ? 'Calories (kcal)'
                  : '${e.key[0].toUpperCase()}${e.key.substring(1)} (g)',
            ),
          ),
        const SizedBox(height: SarvixSpacing.lg),
        FilledButton(
          key: const Key('quick-log'),
          onPressed: () async {
            final values = {
              for (final e in _fields.entries)
                e.key: double.tryParse(e.value.text.replaceAll(',', '.')) ?? 0,
            };
            if (values['kcal']! <= 0) return;
            try {
              await ref.read(lifeApiProvider).addFoodEntry({
                'date': widget.date,
                'meal': widget.meal,
                'name': _name.text.trim().isEmpty
                    ? 'Quick add'
                    : _name.text.trim(),
                'quantity': 1,
                'unit': 'serving',
                'grams': 0,
                'nutrients': {...values, 'fiber': 0},
              });
              if (context.mounted) Navigator.of(context).pop(true);
            } catch (e) {
              if (context.mounted) showError(context, e);
            }
          },
          child: const Text('Log it'),
        ),
      ],
    ),
  );
}
