import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../api/life.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/life_widgets.dart';
import '../productivity/format.dart';
import '../fitness/logic.dart' show trimNum;
import 'checklists.g.dart';
import 'logic.dart';

const _categories = [
  'flights', 'accommodation', 'food', 'transport', 'shopping', //
  'activities', 'insurance', 'visa', 'other',
];

String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

int _seq = 0;
final _random = math.Random();

/// Ids for checklist items and lists, unique within a trip.
String _newId() =>
    '${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}${(_seq++).toRadixString(36)}${_random.nextInt(1 << 16).toRadixString(36)}';

/// One trip: overview with itinerary and bookings, budget and expenses, and
/// checklists. Budgets stay in their own currencies (docs/adr/0016).
class TripScreen extends ConsumerWidget {
  const TripScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(tripProvider(id));
    final trip = detail.value?['trip'] as Json?;
    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: Text(trip == null ? 'Trip' : str(trip, 'name')),
          bottom: const TabBar(
            tabs: [
              Tab(text: 'Overview'),
              Tab(text: 'Budget'),
              Tab(text: 'Checklists'),
            ],
          ),
        ),
        body: switch (detail) {
          AsyncData(:final value) => TabBarView(
            children: [
              _Overview(detail: value),
              _Budget(detail: value),
              _Checklists(detail: value),
            ],
          ),
          AsyncError() => const Center(child: Text("Couldn't load this trip.")),
          _ => const Center(child: CircularProgressIndicator()),
        },
      ),
    );
  }
}

/// Saves a change to the trip, then reloads it (which also undoes the change
/// on screen if the server refused it).
Future<void> _patch(
  WidgetRef ref,
  BuildContext context,
  String id,
  Json patch,
) async {
  try {
    await ref.read(lifeApiProvider).updateTrip(id, patch);
  } catch (e) {
    if (context.mounted) showError(context, e);
  }
  ref.invalidate(tripProvider(id));
}

class _Overview extends ConsumerWidget {
  const _Overview({required this.detail});
  final Json detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final trip = detail['trip']! as Json;
    final id = trip['id']! as String;
    final places = jsonList(detail['places']);
    final itinerary = jsonList(trip['itinerary']);
    final transport = jsonList(trip['transport']);
    final reservations = jsonList(trip['reservations']);
    final mapApp =
        ((ref.read(travelOverviewProvider).value?['prefs'] as Json?)?['mapApp']
            as String?) ??
        'google';
    final done = trip['status'] == 'completed';
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      children: [
        Text(
          '${friendlyDate(str(trip, 'startDate'))} – ${friendlyDate(str(trip, 'endDate'))} · ${_cap(str(trip, 'status'))}',
        ),
        const SizedBox(height: SarvixSpacing.md),
        Text('Destinations', style: theme.textTheme.titleMedium),
        if (places.isEmpty)
          const Text(
            'No destinations yet. Add them on the web or from a place.',
          ),
        for (final p in places)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.place_outlined),
            title: Text(str(p, 'name')),
            trailing: IconButton(
              tooltip: 'Directions',
              icon: const Icon(Icons.directions_outlined),
              onPressed: () => launchUrl(
                Uri.parse(
                  mapAppLink(
                    mapApp,
                    name: str(p, 'name'),
                    lat: numOf(p['lat'])?.toDouble(),
                    lng: numOf(p['lng'])?.toDouble(),
                    directions: true,
                  ),
                ),
                mode: LaunchMode.externalApplication,
              ),
            ),
          ),
        if (itinerary.isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text('Itinerary', style: theme.textTheme.titleMedium),
          for (final day in itinerary) ...[
            Padding(
              padding: const EdgeInsets.only(top: SarvixSpacing.sm),
              child: Text(
                friendlyDate(str(day, 'date')),
                style: theme.textTheme.titleSmall,
              ),
            ),
            for (final item in jsonList(day['items']))
              Text('${item['time'] ?? ''} ${str(item, 'title')}'.trim()),
          ],
        ],
        if (transport.isNotEmpty || reservations.isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text('Bookings', style: theme.textTheme.titleMedium),
          for (final t in transport)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                t['kind'] == 'flight' ? Icons.flight : Icons.train_outlined,
              ),
              title: Text('${str(t, 'from')} → ${str(t, 'to')}'),
              subtitle: Text(
                '${friendlyDate(str(t, 'departDate'))} ${t['departTime'] ?? ''} ${str(t, 'carrier')} ${str(t, 'number')}'
                    .trim(),
              ),
            ),
          for (final r in reservations)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.hotel_outlined),
              title: Text(str(r, 'name')),
              subtitle: Text(friendlyDate(str(r, 'date'))),
            ),
        ],
        const SizedBox(height: SarvixSpacing.xl),
        if (!done)
          FilledButton.icon(
            key: const Key('trip-complete'),
            icon: const Icon(Icons.check),
            label: const Text('Complete trip'),
            onPressed: () => _complete(context, ref, id, places.length),
          ),
        TextButton(
          onPressed: () async {
            final ok = await showDialog<bool>(
              context: context,
              builder: (c) => AlertDialog(
                title: const Text('Delete this trip?'),
                content: const Text(
                  'Its expenses go too. Places stay on your map.',
                ),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(c, false),
                    child: const Text('Cancel'),
                  ),
                  FilledButton(
                    onPressed: () => Navigator.pop(c, true),
                    child: const Text('Delete'),
                  ),
                ],
              ),
            );
            if (ok != true) return;
            await ref.read(lifeApiProvider).deleteTrip(id);
            if (context.mounted) Navigator.of(context).pop();
          },
          child: const Text('Delete trip'),
        ),
      ],
    );
  }

  Future<void> _complete(
    BuildContext context,
    WidgetRef ref,
    String id,
    int placeCount,
  ) async {
    var markVisited = placeCount > 0;
    var addMilestone = true;
    final go = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => AlertDialog(
          title: const Text('Complete trip'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (placeCount > 0)
                CheckboxListTile(
                  value: markVisited,
                  onChanged: (v) => set(() => markVisited = v!),
                  title: Text(
                    placeCount == 1
                        ? 'Mark its place as visited'
                        : 'Mark its $placeCount places as visited',
                  ),
                ),
              CheckboxListTile(
                value: addMilestone,
                onChanged: (v) => set(() => addMilestone = v!),
                title: const Text('Add it to My Journey'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(c, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              key: const Key('trip-complete-confirm'),
              onPressed: () => Navigator.pop(c, true),
              child: const Text('Complete'),
            ),
          ],
        ),
      ),
    );
    if (go != true) return;
    try {
      await ref
          .read(lifeApiProvider)
          .completeTrip(
            id,
            today: ymd(DateTime.now()),
            markVisited: markVisited,
            addMilestone: addMilestone,
          );
    } catch (e) {
      if (context.mounted) showError(context, e);
    }
    ref.invalidate(tripProvider(id));
    ref.invalidate(travelOverviewProvider);
  }
}

class _Budget extends ConsumerWidget {
  const _Budget({required this.detail});
  final Json detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final trip = detail['trip']! as Json;
    final b = detail['budget']! as Json;
    final currency = str(b, 'currency');
    final expenses = jsonList(detail['expenses'])
      ..sort((x, y) => str(y, 'date').compareTo(str(x, 'date')));
    String m(Object? v) => v == null ? '—' : money(v as num, currency);
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      children: [
        StatGrid(
          tiles: [
            StatTile(label: 'Budget', value: m(b['budget'])),
            StatTile(label: 'Spent (your share)', value: m(b['spent'])),
            StatTile(label: 'Remaining', value: m(b['remaining'])),
            StatTile(label: 'Per day left', value: m(b['dailyAllowance'])),
          ],
        ),
        if (b['progress'] case final num p) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text(
            'Budget used: ${trimNum(p)}%${b['alert'] == 'over'
                ? ' · over budget'
                : b['alert'] == 'near'
                ? ' · nearly there'
                : ''}',
          ),
          const SizedBox(height: SarvixSpacing.xs),
          LinearProgressIndicator(value: (p / 100).clamp(0, 1).toDouble()),
        ],
        const SizedBox(height: SarvixSpacing.md),
        for (final c in jsonList(b['byCategory']))
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            title: Text(_cap(str(c, 'category'))),
            trailing: Text('${m(c['actual'])} / ${m(c['planned'])}'),
          ),
        if (jsonList(b['otherCurrencies']).isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text('Not converted yet', style: theme.textTheme.titleSmall),
          Text(
            'No exchange rate is known for these yet. Add one on the web under Cashflow › Settings › Rates.',
            style: theme.textTheme.bodySmall,
          ),
          for (final o in jsonList(b['otherCurrencies']))
            Text(money(o['spent']! as num, str(o, 'currency'))),
        ],
        if (jsonList(b['converted']).isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text(
            'Spending in other currencies is included at the saved rates: '
            '${jsonList(b['converted']).map((c) => '${money(c['spent']! as num, str(c, 'currency'))} = ${m(c['inTripCurrency'])}').join(', ')}.',
            key: const Key('trip-converted'),
            style: theme.textTheme.bodySmall,
          ),
        ],
        const SizedBox(height: SarvixSpacing.md),
        Row(
          children: [
            FilledButton.icon(
              key: const Key('expense-add'),
              icon: const Icon(Icons.add),
              label: const Text('Add expense'),
              onPressed: () async {
                final added = await showModalBottomSheet<bool>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => ExpenseSheet(trip: trip),
                );
                if (added == true) {
                  ref.invalidate(tripProvider(trip['id']! as String));
                }
              },
            ),
            const SizedBox(width: SarvixSpacing.sm),
            OutlinedButton(
              onPressed: () => _setBudget(context, ref, trip),
              child: const Text('Set budget'),
            ),
          ],
        ),
        const SizedBox(height: SarvixSpacing.md),
        Text('Expenses', style: theme.textTheme.titleMedium),
        if (expenses.isEmpty) const Text('No expenses yet.'),
        for (final e in expenses)
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(
              str(e, 'description').isEmpty
                  ? _cap(str(e, 'category'))
                  : str(e, 'description'),
            ),
            subtitle: Text(
              '${friendlyDate(str(e, 'date'))} · ${_cap(str(e, 'category'))}${e['personalShare'] != null ? ' · your share ${money(e['personalShare']! as num, str(e, 'currency'))}' : ''}',
            ),
            trailing: Text(money(e['amount']! as num, str(e, 'currency'))),
            onLongPress: () async {
              await ref.read(lifeApiProvider).deleteExpense(e['id']! as String);
              ref.invalidate(tripProvider(trip['id']! as String));
            },
          ),
      ],
    );
  }

  Future<void> _setBudget(
    BuildContext context,
    WidgetRef ref,
    Json trip,
  ) async {
    final currency = str(trip, 'currency');
    final ctrl = TextEditingController(
      text: trip['budget'] == null
          ? ''
          : money(
              trip['budget']! as num,
              currency,
            ).replaceAll(RegExp(r'[^\d.]'), ''),
    );
    final value = await showDialog<String>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Budget in $currency'),
        content: TextField(
          controller: ctrl,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(
            hintText: 'Leave empty for no budget',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, ctrl.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (value == null || !context.mounted) return;
    final minor = value.trim().isEmpty ? null : parseMinor(value, currency);
    if (value.trim().isNotEmpty && minor == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter the budget as a number.')),
      );
      return;
    }
    await _patch(ref, context, trip['id']! as String, {'budget': minor});
  }
}

/// Adds an expense in any currency; your share is for group costs.
class ExpenseSheet extends ConsumerStatefulWidget {
  const ExpenseSheet({super.key, required this.trip});
  final Json trip;

  @override
  ConsumerState<ExpenseSheet> createState() => _ExpenseSheetState();
}

class _ExpenseSheetState extends ConsumerState<ExpenseSheet> {
  final _amount = TextEditingController();
  final _what = TextEditingController();
  final _share = TextEditingController();
  late String _currency = str(widget.trip, 'currency');
  String _category = 'food';
  String _date = ymd(DateTime.now());
  String? _error;

  @override
  void dispose() {
    _amount.dispose();
    _what.dispose();
    _share.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final amount = parseMinor(_amount.text, _currency);
    if (amount == null || amount == 0) {
      return setState(() => _error = 'Enter an amount.');
    }
    int? share;
    if (_share.text.trim().isNotEmpty) {
      share = parseMinor(_share.text, _currency);
      if (share == null) {
        return setState(
          () => _error = 'Enter your share as a number, or leave it empty.',
        );
      }
      if (share > amount) {
        return setState(
          () => _error = "Your share can't be more than the amount.",
        );
      }
    }
    try {
      await ref.read(lifeApiProvider).addExpense({
        'tripId': widget.trip['id'],
        'date': _date,
        'category': _category,
        'description': _what.text.trim(),
        'amount': amount,
        'currency': _currency,
        'personalShare': share,
      });
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(
          () => _error = e is Exception ? "Couldn't add it. Try again." : '$e',
        );
      }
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
          Text('Add expense', style: Theme.of(context).textTheme.titleLarge),
          if (_error != null)
            Text(
              _error!,
              key: const Key('expense-error'),
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const Key('expense-amount'),
                  controller: _amount,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(labelText: 'Amount'),
                ),
              ),
              const SizedBox(width: SarvixSpacing.sm),
              SizedBox(
                width: 110,
                child: DropdownButtonFormField<String>(
                  key: const Key('expense-currency'),
                  initialValue: _currency,
                  decoration: const InputDecoration(labelText: 'Currency'),
                  items: [
                    for (final c in {_currency, ...travelCurrencies})
                      DropdownMenuItem(value: c, child: Text(c)),
                  ],
                  onChanged: (v) => setState(() => _currency = v!),
                ),
              ),
            ],
          ),
          TextField(
            key: const Key('expense-what'),
            controller: _what,
            decoration: const InputDecoration(labelText: 'What'),
          ),
          DropdownButtonFormField<String>(
            initialValue: _category,
            decoration: const InputDecoration(labelText: 'Category'),
            items: [
              for (final c in _categories)
                DropdownMenuItem(value: c, child: Text(_cap(c))),
            ],
            onChanged: (v) => setState(() => _category = v!),
          ),
          DateField(
            label: 'Date',
            value: _date,
            onChanged: (v) => setState(() => _date = v!),
          ),
          TextField(
            key: const Key('expense-share'),
            controller: _share,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: const InputDecoration(
              labelText: 'Your share, if shared',
              helperText: 'Leave empty if it was all yours.',
            ),
          ),
          const SizedBox(height: SarvixSpacing.lg),
          FilledButton(
            key: const Key('expense-save'),
            onPressed: _add,
            child: const Text('Add'),
          ),
        ],
      ),
    ),
  );
}

final _templates = (jsonDecode(checklistTemplatesJson) as List<Object?>)
    .cast<Json>();

class _Checklists extends ConsumerWidget {
  const _Checklists({required this.detail});
  final Json detail;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final trip = detail['trip']! as Json;
    final id = trip['id']! as String;
    final lists = jsonList(trip['checklists']);
    Future<void> save(List<Json> next) =>
        _patch(ref, context, id, {'checklists': next});
    final done = lists
        .expand((l) => jsonList(l['items']))
        .where((i) => i['done'] == true)
        .length;
    final total = lists.expand((l) => jsonList(l['items'])).length;
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      children: [
        if (total > 0) Text('$done of $total done'),
        for (final l in lists) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text(str(l, 'name'), style: Theme.of(context).textTheme.titleMedium),
          for (final item in jsonList(l['items']))
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              value: item['done'] == true,
              title: Text(str(item, 'text')),
              onChanged: (v) => save([
                for (final x in lists)
                  x == l
                      ? {
                          ...x,
                          'items': [
                            for (final i in jsonList(x['items']))
                              i == item ? {...i, 'done': v} : i,
                          ],
                        }
                      : x,
              ]),
            ),
        ],
        const SizedBox(height: SarvixSpacing.lg),
        Text('Add a checklist', style: Theme.of(context).textTheme.titleSmall),
        Wrap(
          spacing: SarvixSpacing.sm,
          children: [
            for (final t in _templates)
              ActionChip(
                key: Key('checklist-template-${t['id']}'),
                label: Text(str(t, 'name')),
                onPressed: () => save([
                  ...lists,
                  {
                    'id': _newId(),
                    'name': str(t, 'name'),
                    'items': [
                      for (final text
                          in (t['items']! as List<Object?>).cast<String>())
                        {
                          'id': _newId(),
                          'text': text,
                          'done': false,
                          'group': '',
                        },
                    ],
                  },
                ]),
              ),
          ],
        ),
      ],
    );
  }
}
