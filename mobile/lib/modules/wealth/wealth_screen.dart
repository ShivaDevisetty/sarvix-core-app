import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/cashflow.dart';
import '../../theme/tokens.g.dart';
import '../cashflow/shared.dart';
import '../cashflow/txn_form.dart' show txnError;
import '../files/attachments.dart';
import '../productivity/format.dart';

const assetLabels = {
  'fixed_deposit': 'Fixed deposit',
  'retirement': 'Retirement (EPF, PPF, 401(k)…)',
  'real_estate': 'Property',
  'gold': 'Gold',
  'silver': 'Silver',
  'vehicle': 'Vehicle',
  'investment': 'Investments',
  'cash': 'Cash',
  'other': 'Other',
};

/// Net worth from Cashflow accounts and debts plus the assets and
/// liabilities kept here (docs/adr/0021).
class WealthScreen extends ConsumerWidget {
  const WealthScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    watchMoneyFormat(ref);
    final overview = ref.watch(wealthOverviewProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Wealth'),
        actions: [
          IconButton(
            key: const Key('wealth-snapshot'),
            tooltip: 'Save this month’s snapshot',
            icon: const Icon(Icons.camera_outlined),
            onPressed: () async {
              try {
                await ref.read(cashflowApiProvider).snapshot();
                ref.invalidate(wealthOverviewProvider);
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Snapshot saved.')),
                  );
                }
              } on Object catch (e) {
                if (context.mounted) {
                  ScaffoldMessenger.of(context)
                      .showSnackBar(SnackBar(content: Text(txnError(e))));
                }
              }
            },
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('asset-add'),
        icon: const Icon(Icons.add),
        label: const Text('Asset'),
        onPressed: () => showModalBottomSheet<void>(
          context: context,
          isScrollControlled: true,
          builder: (_) => const AssetSheet(),
        ),
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(wealthOverviewProvider.future),
        child: asyncBody(
          overview,
          (o) => _body(context, ref, o),
          what: 'Wealth',
        ),
      ),
    );
  }

  Widget _body(BuildContext context, WidgetRef ref, Json o) {
    final theme = Theme.of(context);
    final cur = str(o, 'currency');
    final privacy = o['privacyMode'] == true;
    final assets = ref.watch(assetsProvider).value ?? const <Json>[];
    final history = jsonList(o['history']);
    Widget figure(String label, Object? minor) => Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Muted(label),
          OneLine(
            child: Amount(
              minor,
              cur,
              privacy: privacy,
              style: theme.textTheme.titleMedium,
            ),
          ),
        ],
      ),
    );
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        96,
      ),
      children: [
        Muted('Net worth on ${friendlyDate(str(o, 'date'))}'),
        OneLine(
          child: Amount(
            o['totalMinor'],
            cur,
            privacy: privacy,
            style: theme.textTheme.displaySmall,
            key: const Key('wealth-total'),
          ),
        ),
        const SizedBox(height: SarvixSpacing.md),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: SarvixSpacing.md,
          children: [
            figure('What you own', o['assetsMinor']),
            figure('What you owe', o['liabilitiesMinor']),
            figure('Liquid', o['liquidMinor']),
          ],
        ),
        if ((o['missingRates'] as List?)?.isNotEmpty ?? false)
          Padding(
            padding: const EdgeInsets.only(top: SarvixSpacing.sm),
            child: Muted(
              'Not counted until a rate is known: ${(o['missingRates']! as List).join(', ')}',
            ),
          ),
        for (final (key, title) in [
          ('byType', 'What you own'),
          ('owed', 'What you owe'),
          ('byCurrency', 'By currency'),
        ])
          if (jsonList(o[key]).isNotEmpty) ...[
            const SizedBox(height: SarvixSpacing.lg),
            Text(title, style: theme.textTheme.titleMedium),
            for (final s in jsonList(o[key]))
              ListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                title: Text(str(s, 'label')),
                trailing: Amount(s['amountMinor'], cur, privacy: privacy),
              ),
          ],
        if (history.isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.lg),
          Text('History', style: theme.textTheme.titleMedium),
          for (final h in history.reversed.take(12))
            ListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              title: Text(str(h, 'month').substring(0, 7)),
              trailing: Amount(h['totalMinor'], cur, privacy: privacy),
            ),
        ],
        if (jsonList(o['goals']).isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.lg),
          Text('Goals', style: theme.textTheme.titleMedium),
          for (final g in jsonList(o['goals']))
            Padding(
              padding: const EdgeInsets.only(bottom: SarvixSpacing.md),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(str(g, 'name')),
                  LinearProgressIndicator(
                    value: ((g['pct'] as num?) ?? 0).clamp(0, 100) / 100,
                    minHeight: 6,
                  ),
                  Muted(
                    privacy
                        ? '${g['pct']}%'
                        : '${g['pct']}% of ${cash(g['targetMinor'], str(g, 'currency'))}',
                  ),
                ],
              ),
            ),
        ],
        const SizedBox(height: SarvixSpacing.lg),
        Text('Assets', style: theme.textTheme.titleMedium),
        if (assets.isEmpty)
          const Muted(
            'Add fixed deposits, retirement funds, property, gold and more. Accounts and debts come from Cashflow.',
          ),
        for (final a in assets.where((a) => a['archived'] != true))
          Card(
            child: ListTile(
              key: Key('asset-${a['id']}'),
              title: Text(str(a, 'name')),
              subtitle: Text(
                [
                  assetLabels[a['type']] ?? str(a, 'type'),
                  if (a['valueDate'] case final String d) friendlyDate(d),
                  if (a['accountId'] != null) 'From Cashflow',
                ].join(' · '),
              ),
              trailing: a['valueMinor'] == null
                  ? const Text('No value')
                  : Amount(
                      a['valueMinor'],
                      str(a, 'currency'),
                      privacy: privacy,
                    ),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => AssetScreen(asset: a)),
              ),
            ),
          ),
      ],
    );
  }
}

/// Add an asset with today's value.
class AssetSheet extends ConsumerStatefulWidget {
  const AssetSheet({super.key});

  @override
  ConsumerState<AssetSheet> createState() => _AssetSheetState();
}

class _AssetSheetState extends ConsumerState<AssetSheet> {
  final _name = TextEditingController();
  final _value = TextEditingController();
  String _type = 'fixed_deposit';
  String? _currency;
  bool _liquid = false;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _value.dispose();
    super.dispose();
  }

  Future<void> _save(String cur) async {
    if (_name.text.trim().isEmpty) {
      setState(() => _error = 'Give the asset a name.');
      return;
    }
    final value = _value.text.trim().isEmpty
        ? null
        : parseAmount(_value.text, cur);
    if (_value.text.trim().isNotEmpty && value == null) {
      setState(() => _error = 'Enter the value as a number.');
      return;
    }
    setState(() => _saving = true);
    try {
      await ref.read(cashflowApiProvider).createAsset({
        'name': _name.text.trim(),
        'type': _type,
        'currency': cur,
        'liquid': _liquid,
        'valueMinor': ?value,
        if (value != null) 'valueDate': ymd(DateTime.now()),
      });
      ref
        ..invalidate(assetsProvider)
        ..invalidate(wealthOverviewProvider);
      if (mounted) Navigator.of(context).pop();
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = txnError(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final reporting =
        ref.watch(cashflowLookupsProvider).value?.currency ?? 'INR';
    final cur = _currency ?? reporting;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        MediaQuery.of(context).viewInsets.bottom + SarvixSpacing.lg,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('New asset', style: Theme.of(context).textTheme.titleMedium),
          TextField(
            key: const Key('asset-name'),
            controller: _name,
            decoration: const InputDecoration(labelText: 'Name'),
          ),
          DropdownButtonFormField<String>(
            initialValue: _type,
            decoration: const InputDecoration(labelText: 'Type'),
            items: [
              for (final e in assetLabels.entries)
                DropdownMenuItem(value: e.key, child: Text(e.value)),
            ],
            onChanged: (v) => setState(() => _type = v ?? 'other'),
          ),
          DropdownButtonFormField<String>(
            initialValue: cur,
            decoration: const InputDecoration(labelText: 'Currency'),
            items: [
              for (final c in {reporting, ...cashflowCurrencies})
                DropdownMenuItem(value: c, child: Text(c)),
            ],
            onChanged: (v) => setState(() => _currency = v),
          ),
          TextField(
            key: const Key('asset-value'),
            controller: _value,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Value today',
              suffixText: cur,
            ),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Can become cash within days'),
            value: _liquid,
            onChanged: (v) => setState(() => _liquid = v),
          ),
          if (_error != null)
            Text(
              _error!,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          FilledButton(
            key: const Key('asset-save'),
            onPressed: _saving ? null : () => _save(cur),
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }
}

/// One asset: its valuations (add today's), and its documents.
class AssetScreen extends ConsumerStatefulWidget {
  const AssetScreen({super.key, required this.asset});
  final Json asset;

  @override
  ConsumerState<AssetScreen> createState() => _AssetScreenState();
}

class _AssetScreenState extends ConsumerState<AssetScreen> {
  final _value = TextEditingController();
  late List<Json> _valuations = jsonList(widget.asset['valuations']);

  @override
  void dispose() {
    _value.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final cur = str(widget.asset, 'currency');
    final v = parseAmount(_value.text, cur);
    if (v == null) return;
    try {
      final a = await ref
          .read(cashflowApiProvider)
          .addValuation(widget.asset['id']! as String, ymd(DateTime.now()), v);
      ref
        ..invalidate(assetsProvider)
        ..invalidate(wealthOverviewProvider);
      if (mounted) {
        setState(() {
          // Offline the change waits in the outbox; show it meanwhile.
          final next = jsonList(a['valuations']);
          _valuations = next.isNotEmpty
              ? next
              : [
                  ..._valuations,
                  {'date': ymd(DateTime.now()), 'valueMinor': v},
                ];
          _value.clear();
        });
      }
    } on Object catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(txnError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.asset;
    final cur = str(a, 'currency');
    final privacy = ref.watch(cashflowLookupsProvider).value?.privacy ?? false;
    final linked = a['accountId'] != null;
    return Scaffold(
      appBar: AppBar(title: Text(str(a, 'name'))),
      body: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        children: [
          Muted(assetLabels[a['type']] ?? str(a, 'type')),
          if (linked)
            const Muted(
              'Its value is the linked Cashflow account’s balance, so it is counted once.',
            )
          else ...[
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const Key('valuation-value'),
                    controller: _value,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Value today',
                      suffixText: cur,
                    ),
                  ),
                ),
                IconButton(
                  key: const Key('valuation-add'),
                  tooltip: 'Add valuation',
                  onPressed: _add,
                  icon: const Icon(Icons.add),
                ),
              ],
            ),
            for (final v in _valuations.reversed)
              ListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                title: Text(friendlyDate(str(v, 'date'))),
                trailing: Amount(v['valueMinor'], cur, privacy: privacy),
              ),
          ],
          const SizedBox(height: SarvixSpacing.lg),
          AttachmentsSection(module: 'asset', recordId: a['id']! as String),
        ],
      ),
    );
  }
}
