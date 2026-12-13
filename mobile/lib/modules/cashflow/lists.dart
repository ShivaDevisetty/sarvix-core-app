import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/cashflow.dart';
import '../../theme/tokens.g.dart';
import '../files/attachments.dart';
import '../productivity/format.dart';
import 'cashflow_screen.dart' show openAddTransaction;
import 'shared.dart';
import 'txn_form.dart' show txnError;

// --- Transactions --------------------------------------------------------------

/// One entry in a list: payee or type, account and date, signed amount.
class TxnTile extends ConsumerWidget {
  const TxnTile({super.key, required this.txn, required this.privacy});
  final Json txn;
  final bool privacy;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lookups = ref.watch(cashflowLookupsProvider).value;
    final t = txn;
    final title =
        (t['payee'] as String?) ?? txnTypeLabels[t['type']] ?? str(t, 'type');
    final parts = [
      friendlyDate(str(t, 'date')),
      ?lookups?.accountName(t['accountId'] as String?),
      if (t['status'] == 'in_transit') 'In transit',
      if (t['status'] == 'pending') 'Pending',
    ];
    return ListTile(
      key: Key('txn-${t['id']}'),
      contentPadding: EdgeInsets.zero,
      title: Text(title, overflow: TextOverflow.ellipsis),
      subtitle: Text(parts.join(' · ')),
      trailing: Amount(
        t['amountMinor'],
        str(t, 'currency'),
        privacy: privacy,
        sign: true,
        colorBySign: true,
      ),
      onTap: () => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (_) => TxnDetailSheet(txn: t),
      ),
    );
  }
}

/// A transaction's details, with receive (in transit), delete and receipts.
class TxnDetailSheet extends ConsumerStatefulWidget {
  const TxnDetailSheet({super.key, required this.txn});
  final Json txn;

  @override
  ConsumerState<TxnDetailSheet> createState() => _TxnDetailSheetState();
}

class _TxnDetailSheetState extends ConsumerState<TxnDetailSheet> {
  bool _busy = false;

  Future<void> _run(Future<Object?> Function() action) async {
    setState(() => _busy = true);
    try {
      await action();
      refreshCashflow(ref);
      if (mounted) Navigator.of(context).pop();
    } on Object catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(txnError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.txn;
    final theme = Theme.of(context);
    final api = ref.read(cashflowApiProvider);
    final lookups = ref.watch(cashflowLookupsProvider).value;
    final id = t['id']! as String;
    final converted = t['currency'] != t['reportingCurrency'];
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.7,
      builder: (context, scroll) => ListView(
        controller: scroll,
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        children: [
          Text(
            (t['payee'] as String?) ?? txnTypeLabels[t['type']] ?? '',
            style: theme.textTheme.titleLarge,
          ),
          Muted(
            '${txnTypeLabels[t['type']]} · ${friendlyDate(str(t, 'date'))}',
          ),
          const SizedBox(height: SarvixSpacing.md),
          Text(
            cash(t['amountMinor'], str(t, 'currency'), sign: true),
            style: theme.textTheme.headlineSmall,
          ),
          if (converted)
            Muted(
              '${cash(t['reportingMinor'], str(t, 'reportingCurrency'), sign: true)} at ${t['rate']}',
            ),
          const SizedBox(height: SarvixSpacing.md),
          if (lookups != null) ...[
            Text('Account: ${lookups.accountName(t['accountId'] as String?)}'),
            if (t['categoryId'] != null)
              Text(
                'Category: ${lookups.categoryName(t['categoryId'] as String?)}',
              ),
          ],
          if (t['note'] case final String note when note.isNotEmpty) Text(note),
          if ((t['tags'] as List?)?.isNotEmpty ?? false)
            Wrap(
              spacing: SarvixSpacing.xs,
              children: [
                for (final tag in (t['tags']! as List).cast<String>())
                  Chip(label: Text(tag)),
              ],
            ),
          const SizedBox(height: SarvixSpacing.md),
          if (t['status'] == 'in_transit')
            FilledButton.icon(
              key: const Key('txn-receive'),
              onPressed: _busy
                  ? null
                  : () =>
                        _run(() => api.receive(id, ymd(DateTime.now()), null)),
              icon: const Icon(Icons.call_received),
              label: const Text('Mark received today'),
            ),
          OutlinedButton.icon(
            key: const Key('txn-delete'),
            onPressed: _busy
                ? null
                : () => _run(() => api.deleteTransaction(id)),
            icon: const Icon(Icons.delete_outline),
            label: Text(
              t['groupId'] != null
                  ? 'Delete (and its linked entries)'
                  : 'Delete',
            ),
          ),
          const SizedBox(height: SarvixSpacing.lg),
          AttachmentsSection(module: 'transaction', recordId: id),
        ],
      ),
    );
  }
}

/// Every transaction, searchable by payee and note, newest first.
class TransactionsScreen extends ConsumerStatefulWidget {
  const TransactionsScreen({super.key});

  @override
  ConsumerState<TransactionsScreen> createState() => _TransactionsScreenState();
}

class _TransactionsScreenState extends ConsumerState<TransactionsScreen> {
  final _search = TextEditingController();
  Timer? _debounce;
  String? _type;
  List<Json> _items = [];
  String? _cursor;
  Json? _page;
  Object? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load({bool more = false}) async {
    setState(() => _loading = true);
    try {
      final page = await ref
          .read(cashflowApiProvider)
          .transactions(
            q: _search.text.trim(),
            type: _type,
            cursor: more ? _cursor : null,
          );
      if (!mounted) return;
      setState(() {
        _page = page;
        _items = [if (more) ..._items, ...jsonList(page['items'])];
        _cursor = page['nextCursor'] as String?;
        _error = null;
        _loading = false;
      });
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _error = e;
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final privacy = ref.watch(cashflowLookupsProvider).value?.privacy ?? false;
    final totals = _page?['totals'] as Json?;
    final cur = _page?['currency'] as String?;
    return Scaffold(
      appBar: AppBar(title: const Text('Transactions')),
      floatingActionButton: FloatingActionButton(
        tooltip: 'Add transaction',
        onPressed: () async {
          if (await openAddTransaction(context)) _load();
        },
        child: const Icon(Icons.add),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            TextField(
              key: const Key('txn-search'),
              controller: _search,
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search),
                labelText: 'Search payee or note',
              ),
              onChanged: (_) {
                _debounce?.cancel();
                _debounce = Timer(const Duration(milliseconds: 350), _load);
              },
            ),
            const SizedBox(height: SarvixSpacing.sm),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final (value, label) in [
                    (null, 'All'),
                    ('expense', 'Expenses'),
                    ('income', 'Income'),
                    ('transfer', 'Transfers'),
                    ('international', 'International'),
                    ('split', 'Splits'),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: SarvixSpacing.xs),
                      child: ChoiceChip(
                        label: Text(label),
                        selected: _type == value,
                        onSelected: (_) {
                          setState(() => _type = value);
                          _load();
                        },
                      ),
                    ),
                ],
              ),
            ),
            if (totals != null && cur != null) ...[
              const SizedBox(height: SarvixSpacing.sm),
              Muted(
                privacy
                    ? 'Totals hidden'
                    : 'In ${cash(totals['income'], cur)} · Out ${cash(totals['expense'], cur)}',
              ),
            ],
            if (_error != null)
              Padding(
                padding: const EdgeInsets.all(SarvixSpacing.lg),
                child: Text(txnError(_error!)),
              ),
            if (!_loading && _items.isEmpty && _error == null)
              const Padding(
                padding: EdgeInsets.all(SarvixSpacing.lg),
                child: Muted('No transactions match.'),
              ),
            for (final t in _items) TxnTile(txn: t, privacy: privacy),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(SarvixSpacing.lg),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_cursor != null)
              TextButton(
                onPressed: () => _load(more: true),
                child: const Text('Load more'),
              ),
          ],
        ),
      ),
    );
  }
}

// --- Accounts -------------------------------------------------------------------

class AccountsScreen extends ConsumerWidget {
  const AccountsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final lookups = ref.watch(cashflowLookupsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Accounts')),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('account-add'),
        icon: const Icon(Icons.add),
        label: const Text('Account'),
        onPressed: () => showModalBottomSheet<void>(
          context: context,
          isScrollControlled: true,
          builder: (_) => const AccountSheet(),
        ),
      ),
      body: asyncBody(lookups, (l) {
        if (l.accounts.isEmpty) {
          return const Center(child: Muted('No accounts yet.'));
        }
        return ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            for (final a in l.accounts)
              Card(
                child: ListTile(
                  key: Key('account-${a['id']}'),
                  title: Text(str(a, 'name')),
                  subtitle: Text(
                    '${accountTypeLabels[a['type']] ?? a['type']}${a['archived'] == true ? ' · Archived' : ''}',
                  ),
                  trailing: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Amount(
                        a['balanceMinor'],
                        str(a, 'currency'),
                        privacy: l.privacy,
                        colorBySign: true,
                      ),
                      if (a['currency'] != l.currency &&
                          a['reportingBalanceMinor'] != null &&
                          !l.privacy)
                        Muted(cash(a['reportingBalanceMinor'], l.currency)),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: SarvixSpacing.sm),
            const Muted(
              'Balances are the opening balance plus everything recorded. Offline, they update when you reconnect.',
            ),
          ],
        );
      }),
    );
  }
}

class AccountSheet extends ConsumerStatefulWidget {
  const AccountSheet({super.key});

  @override
  ConsumerState<AccountSheet> createState() => _AccountSheetState();
}

class _AccountSheetState extends ConsumerState<AccountSheet> {
  final _name = TextEditingController();
  final _opening = TextEditingController();
  String _type = 'bank';
  String? _currency;
  String? _error;
  bool _saving = false;

  @override
  void dispose() {
    _name.dispose();
    _opening.dispose();
    super.dispose();
  }

  Future<void> _save(String cur) async {
    if (_name.text.trim().isEmpty) {
      setState(() => _error = 'Give the account a name.');
      return;
    }
    final text = _opening.text.trim();
    final negative = text.startsWith('-');
    final opening = text.isEmpty
        ? '0'
        : parseAmount(negative ? text.substring(1) : text, cur);
    if (opening == null) {
      setState(() => _error = 'Enter the opening balance as a number.');
      return;
    }
    setState(() => _saving = true);
    try {
      await ref.read(cashflowApiProvider).createAccount({
        'name': _name.text.trim(),
        'type': _type,
        'currency': cur,
        'openingMinor': negative ? '-$opening' : opening,
      });
      refreshCashflow(ref);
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
    final l = ref.watch(cashflowLookupsProvider).value;
    final cur = _currency ?? l?.currency ?? 'INR';
    final currencies = {
      ...?(l?.profile['currencies'] as List?)?.cast<String>(),
      ...cashflowCurrencies,
    };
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
          Text('New account', style: Theme.of(context).textTheme.titleMedium),
          TextField(
            key: const Key('account-name'),
            controller: _name,
            decoration: const InputDecoration(labelText: 'Name'),
          ),
          DropdownButtonFormField<String>(
            initialValue: _type,
            decoration: const InputDecoration(labelText: 'Type'),
            items: [
              for (final e in accountTypeLabels.entries)
                DropdownMenuItem(value: e.key, child: Text(e.value)),
            ],
            onChanged: (v) => setState(() => _type = v ?? 'bank'),
          ),
          DropdownButtonFormField<String>(
            key: const Key('account-currency'),
            initialValue: cur,
            decoration: const InputDecoration(labelText: 'Currency'),
            items: [
              for (final c in currencies)
                DropdownMenuItem(value: c, child: Text(c)),
            ],
            onChanged: (v) => setState(() => _currency = v),
          ),
          TextField(
            key: const Key('account-opening'),
            controller: _opening,
            keyboardType: const TextInputType.numberWithOptions(
              decimal: true,
              signed: true,
            ),
            decoration: InputDecoration(
              labelText: 'Balance today',
              suffixText: cur,
              helperText: _type == 'credit_card'
                  ? 'What you owe, as a negative number'
                  : null,
            ),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: SarvixSpacing.sm),
              child: Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          const SizedBox(height: SarvixSpacing.md),
          FilledButton(
            key: const Key('account-save'),
            onPressed: _saving ? null : () => _save(cur),
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }
}

// --- Budgets --------------------------------------------------------------------

class BudgetsScreen extends ConsumerStatefulWidget {
  const BudgetsScreen({super.key});

  @override
  ConsumerState<BudgetsScreen> createState() => _BudgetsScreenState();
}

class _BudgetsScreenState extends ConsumerState<BudgetsScreen> {
  final _afford = TextEditingController();
  Json? _answer;

  @override
  void dispose() {
    _afford.dispose();
    super.dispose();
  }

  Future<void> _ask(String cur) async {
    final minor = parseAmount(_afford.text, cur);
    if (minor == null) return;
    try {
      final a = await ref.read(cashflowApiProvider).afford(minor);
      if (mounted) setState(() => _answer = a);
    } on Object catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(txnError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final budgets = ref.watch(budgetsProvider);
    final l = ref.watch(cashflowLookupsProvider).value;
    final cur = l?.currency ?? 'INR';
    final privacy = l?.privacy ?? false;
    return Scaffold(
      appBar: AppBar(title: const Text('Budgets')),
      body: asyncBody(
        budgets,
        (items) => ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            Text('Can I afford it?', style: theme.textTheme.titleMedium),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const Key('afford-amount'),
                    controller: _afford,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Amount',
                      suffixText: cur,
                    ),
                  ),
                ),
                const SizedBox(width: SarvixSpacing.sm),
                FilledButton(
                  key: const Key('afford-ask'),
                  onPressed: () => _ask(cur),
                  child: const Text('Check'),
                ),
              ],
            ),
            if (_answer case final a?)
              Padding(
                padding: const EdgeInsets.only(top: SarvixSpacing.sm),
                child: Row(
                  children: [
                    Icon(
                      a['affordable'] == true
                          ? Icons.check_circle_outline
                          : Icons.warning_amber,
                    ),
                    const SizedBox(width: SarvixSpacing.sm),
                    Expanded(child: Text(str(a, 'reason'))),
                  ],
                ),
              ),
            const SizedBox(height: SarvixSpacing.lg),
            if (items.isEmpty)
              const Muted(
                'No budgets yet. Create one on the web under Cashflow › Budgets; it shows here.',
              ),
            for (final b in items) ...[
              Text(
                str(b['budget']! as Json, 'name'),
                style: theme.textTheme.titleMedium,
              ),
              Muted(
                '${friendlyDate(str(b['period']! as Json, 'start'))} – ${friendlyDate(str(b['period']! as Json, 'end'))}',
              ),
              const SizedBox(height: SarvixSpacing.sm),
              for (final line in jsonList(b['lines']))
                Padding(
                  padding: const EdgeInsets.only(bottom: SarvixSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        l?.categoryName(line['categoryId'] as String?) ??
                            'Category',
                      ),
                      Meter(
                        pct: (line['pct'] as num?)?.toInt() ?? 0,
                        label: privacy
                            ? 'of plan'
                            : '${cash(line['spent'], cur)} of ${cash(line['planned'], cur)}',
                      ),
                    ],
                  ),
                ),
              const Divider(),
            ],
          ],
        ),
        what: 'budgets',
      ),
    );
  }
}

// --- Bills ----------------------------------------------------------------------

class BillsScreen extends ConsumerWidget {
  const BillsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final bills = ref.watch(billsProvider);
    final privacy = ref.watch(cashflowLookupsProvider).value?.privacy ?? false;
    final api = ref.read(cashflowApiProvider);
    Future<void> act(Future<Object?> Function() f) async {
      try {
        await f();
        refreshCashflow(ref);
      } on Object catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(txnError(e))));
        }
      }
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Bills and subscriptions')),
      body: asyncBody(bills, (b) {
        final timeline = jsonList(b['timeline'])
            .where((o) => o['status'] != 'paid' && o['status'] != 'skipped');
        return ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            Muted(
              privacy
                  ? 'About a month of bills'
                  : 'About ${cash(b['monthlyTotalMinor'], str(b, 'currency'))} a month. Marking a bill paid records the expense; Sarvix never moves money.',
            ),
            const SizedBox(height: SarvixSpacing.md),
            Text('Coming up', style: theme.textTheme.titleMedium),
            if (timeline.isEmpty) const Muted('Nothing due.'),
            for (final o in timeline)
              Card(
                child: ListTile(
                  key: Key('occ-${o['id']}'),
                  title: Text(str(o, 'name')),
                  subtitle: Text(
                    '${o['overdue'] == true ? 'Overdue · ' : ''}${friendlyDate(str(o, 'dueDate'))}${o['status'] == 'partial' ? ' · Part paid' : ''}',
                    style: o['overdue'] == true
                        ? TextStyle(color: theme.colorScheme.error)
                        : null,
                  ),
                  trailing: PopupMenuButton<String>(
                    key: Key('occ-menu-${o['id']}'),
                    tooltip: 'Bill actions',
                    onSelected: (v) => act(
                      () => v == 'skip'
                          ? api.skipOccurrence(o['id']! as String)
                          : api.payOccurrence(o['id']! as String, {
                              'date': ymd(DateTime.now()),
                            }),
                    ),
                    itemBuilder: (_) => const [
                      PopupMenuItem(value: 'pay', child: Text('Mark paid')),
                      PopupMenuItem(
                        value: 'skip',
                        child: Text('Skip this one'),
                      ),
                    ],
                    child: Padding(
                      padding: const EdgeInsets.all(SarvixSpacing.sm),
                      child: o['expectedMinor'] == null
                          ? const Text('Varies')
                          : Amount(
                              o['expectedMinor'],
                              str(o, 'currency'),
                              privacy: privacy,
                            ),
                    ),
                  ),
                ),
              ),
            const SizedBox(height: SarvixSpacing.lg),
            Text('All bills', style: theme.textTheme.titleMedium),
            for (final bill in jsonList(b['items']))
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(str(bill, 'name')),
                subtitle: Text(
                  [
                    str(bill, 'frequency'),
                    if (bill['status'] != 'active') str(bill, 'status'),
                    if (bill['trialEnds'] case final String t)
                      'Trial ends ${friendlyDate(t)}',
                  ].join(' · '),
                ),
                trailing: Text(friendlyDate(str(bill, 'nextDue'))),
              ),
            if (jsonList(b['items']).isEmpty)
              const Muted('Add bills on the web under Cashflow › Bills.'),
          ],
        );
      }, what: 'bills'),
    );
  }
}

// --- Debts ----------------------------------------------------------------------

class DebtsScreen extends ConsumerWidget {
  const DebtsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final debts = ref.watch(debtsProvider);
    final privacy = ref.watch(cashflowLookupsProvider).value?.privacy ?? false;
    return Scaffold(
      appBar: AppBar(title: const Text('Debts and shared money')),
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.add),
        label: const Text('Lend or borrow'),
        onPressed: () => openAddTransaction(context, type: 'lent'),
      ),
      body: asyncBody(debts, (d) {
        final cur = str(d, 'currency');
        return ListView(
          padding: const EdgeInsets.fromLTRB(
            SarvixSpacing.lg,
            SarvixSpacing.lg,
            SarvixSpacing.lg,
            96,
          ),
          children: [
            Row(
              children: [
                Expanded(
                  child: _Figure(
                    'Owed to you',
                    Amount(d['owedToYouMinor'], cur, privacy: privacy),
                  ),
                ),
                Expanded(
                  child: _Figure(
                    'You owe',
                    Amount(d['youOweMinor'], cur, privacy: privacy),
                  ),
                ),
              ],
            ),
            const SizedBox(height: SarvixSpacing.md),
            if (jsonList(d['items']).isEmpty)
              const Muted('No debts. Money lent or borrowed shows here.'),
            for (final debt in jsonList(d['items']))
              Card(
                child: ListTile(
                  key: Key('debt-${debt['id']}'),
                  title: Text(
                    '${debt['direction'] == 'lent' ? 'Lent to' : 'Borrowed from'} ${debt['counterparty']}',
                  ),
                  subtitle: Text(
                    debt['status'] == 'open'
                        ? 'Since ${friendlyDate(str(debt, 'startDate'))}'
                        : str(debt, 'status').replaceAll('_', ' '),
                  ),
                  trailing: Amount(
                    debt['totalDueMinor'],
                    str(debt, 'currency'),
                    privacy: privacy,
                  ),
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => DebtScreen(debt: debt),
                    ),
                  ),
                ),
              ),
          ],
        );
      }, what: 'debts'),
    );
  }
}

class _Figure extends StatelessWidget {
  const _Figure(this.label, this.value);
  final String label;
  final Widget value;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Muted(label),
      DefaultTextStyle.merge(
        style: Theme.of(context).textTheme.titleLarge,
        child: value,
      ),
    ],
  );
}

/// One debt: what is left, its repayment schedule, an extra-payment check, a
/// reminder to copy, and its receipts.
class DebtScreen extends ConsumerStatefulWidget {
  const DebtScreen({super.key, required this.debt});
  final Json debt;

  @override
  ConsumerState<DebtScreen> createState() => _DebtScreenState();
}

class _DebtScreenState extends ConsumerState<DebtScreen> {
  final _payment = TextEditingController();
  Json? _schedule;
  Object? _error;

  String get _id => widget.debt['id']! as String;
  String get _cur => str(widget.debt, 'currency');

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _payment.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final s = await ref
          .read(cashflowApiProvider)
          .debtSchedule(_id, paymentMinor: parseAmount(_payment.text, _cur));
      if (mounted) setState(() => _schedule = s);
    } on Object catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _reminder() async {
    try {
      final r = await ref.read(cashflowApiProvider).reminder(_id);
      await Clipboard.setData(ClipboardData(text: str(r, 'text')));
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Reminder copied. Paste it into any message.'),
          ),
        );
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
    final d = widget.debt;
    final theme = Theme.of(context);
    final privacy = ref.watch(cashflowLookupsProvider).value?.privacy ?? false;
    final s = _schedule;
    final rows = jsonList(s?['rows']);
    return Scaffold(
      appBar: AppBar(title: Text(str(d, 'counterparty'))),
      body: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.lg),
        children: [
          Row(
            children: [
              Expanded(
                child: _Figure(
                  'Principal left',
                  Amount(d['principalLeftMinor'], _cur, privacy: privacy),
                ),
              ),
              Expanded(
                child: _Figure(
                  'Interest due',
                  Amount(d['interestDueMinor'], _cur, privacy: privacy),
                ),
              ),
            ],
          ),
          const SizedBox(height: SarvixSpacing.md),
          Wrap(
            spacing: SarvixSpacing.sm,
            children: [
              if (d['status'] == 'open')
                FilledButton.icon(
                  key: const Key('debt-repay'),
                  onPressed: () async {
                    if (await openAddTransaction(
                      context,
                      type: 'repayment',
                      debtId: _id,
                    )) {
                      ref.invalidate(debtsProvider);
                      if (context.mounted) Navigator.of(context).pop();
                    }
                  },
                  icon: const Icon(Icons.payments_outlined),
                  label: Text(
                    d['direction'] == 'lent'
                        ? 'Record repaid'
                        : 'Record payment',
                  ),
                ),
              if (d['direction'] == 'lent' && d['status'] == 'open')
                OutlinedButton.icon(
                  key: const Key('debt-reminder'),
                  onPressed: _reminder,
                  icon: const Icon(Icons.content_copy),
                  label: const Text('Copy a reminder'),
                ),
            ],
          ),
          const SizedBox(height: SarvixSpacing.lg),
          Text('Schedule', style: theme.textTheme.titleMedium),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const Key('debt-payment'),
                  controller: _payment,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: InputDecoration(
                    labelText: 'Monthly payment (try a bigger one)',
                    suffixText: _cur,
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Work it out',
                onPressed: _load,
                icon: const Icon(Icons.calculate_outlined),
              ),
            ],
          ),
          if (_error != null) Text(txnError(_error!)),
          if (s != null) ...[
            const SizedBox(height: SarvixSpacing.sm),
            Text(
              s['payoffDate'] == null
                  ? 'Set a term or a monthly payment to see a payoff date.'
                  : 'Paid off ${friendlyDate(str(s, 'payoffDate'))}'
                        '${privacy ? '' : ' · interest ${cash(s['totalInterestMinor'], _cur)}'}',
              key: const Key('debt-payoff'),
            ),
            if (rows.isNotEmpty && !privacy)
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: DataTable(
                  columns: const [
                    DataColumn(label: Text('#')),
                    DataColumn(label: Text('Date')),
                    DataColumn(label: Text('Payment'), numeric: true),
                    DataColumn(label: Text('Interest'), numeric: true),
                    DataColumn(label: Text('Left'), numeric: true),
                  ],
                  rows: [
                    for (final r in rows.take(120))
                      DataRow(
                        cells: [
                          DataCell(Text('${r['n']}')),
                          DataCell(Text(str(r, 'date'))),
                          DataCell(Text(cash(r['paymentMinor'], _cur))),
                          DataCell(Text(cash(r['interestMinor'], _cur))),
                          DataCell(Text(cash(r['balanceMinor'], _cur))),
                        ],
                      ),
                  ],
                ),
              ),
          ],
          const SizedBox(height: SarvixSpacing.lg),
          AttachmentsSection(module: 'debt', recordId: _id),
        ],
      ),
    );
  }
}

// --- Insights -------------------------------------------------------------------

class InsightsScreen extends ConsumerStatefulWidget {
  const InsightsScreen({super.key});

  @override
  ConsumerState<InsightsScreen> createState() => _InsightsScreenState();
}

class _InsightsScreenState extends ConsumerState<InsightsScreen> {
  int _months = 1;
  late Future<Json> _data = _fetch();

  Future<Json> _fetch() {
    final now = DateTime.now();
    final from = DateTime(now.year, now.month - _months + 1);
    return ref
        .read(cashflowApiProvider)
        .insights(from: ymd(from), to: ymd(now));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final privacy = ref.watch(cashflowLookupsProvider).value?.privacy ?? false;
    return Scaffold(
      appBar: AppBar(title: const Text('Insights')),
      body: FutureBuilder<Json>(
        future: _data,
        builder: (context, snap) {
          if (snap.hasError) return Center(child: Text(txnError(snap.error!)));
          final i = snap.data;
          if (i == null) {
            return const Center(child: CircularProgressIndicator());
          }
          final cur = str(i, 'currency');
          final totals = i['totals']! as Json;
          final cats = jsonList(i['byCategory']);
          final top = cats.isEmpty
              ? BigInt.one
              : cats
                    .map((c) => big(c['amountMinor']))
                    .reduce((a, b) => a > b ? a : b);
          return ListView(
            padding: const EdgeInsets.all(SarvixSpacing.lg),
            children: [
              SegmentedButton<int>(
                segments: const [
                  ButtonSegment(value: 1, label: Text('Month')),
                  ButtonSegment(value: 3, label: Text('3 months')),
                  ButtonSegment(value: 12, label: Text('Year')),
                ],
                selected: {_months},
                onSelectionChanged: (s) => setState(() {
                  _months = s.first;
                  _data = _fetch();
                }),
              ),
              const SizedBox(height: SarvixSpacing.md),
              Row(
                children: [
                  Expanded(
                    child: _Figure(
                      'Income',
                      Amount(totals['income'], cur, privacy: privacy),
                    ),
                  ),
                  Expanded(
                    child: _Figure(
                      'Spending',
                      Amount(totals['expense'], cur, privacy: privacy),
                    ),
                  ),
                  Expanded(
                    child: _Figure(
                      'Net',
                      Amount(totals['net'], cur, privacy: privacy, sign: true),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: SarvixSpacing.lg),
              Text('By category', style: theme.textTheme.titleMedium),
              if (cats.isEmpty) const Muted('No spending in this period.'),
              // A list with bars: the bars add the shape, the text is the data.
              for (final c in cats.take(12))
                Padding(
                  padding: const EdgeInsets.symmetric(
                    vertical: SarvixSpacing.xs,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(child: Text(str(c, 'label'))),
                          Amount(c['amountMinor'], cur, privacy: privacy),
                        ],
                      ),
                      if (!privacy)
                        ClipRRect(
                          borderRadius: BorderRadius.circular(4),
                          child: LinearProgressIndicator(
                            value: top == BigInt.zero
                                ? 0
                                : big(c['amountMinor']) / top,
                            minHeight: 6,
                          ),
                        ),
                    ],
                  ),
                ),
              const SizedBox(height: SarvixSpacing.lg),
              Text('By month', style: theme.textTheme.titleMedium),
              for (final m in jsonList(i['byMonth']))
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(str(m, 'month')),
                  subtitle: privacy
                      ? null
                      : Text(
                          'In ${cash(m['income'], cur)} · Out ${cash(m['expense'], cur)}',
                        ),
                ),
              const SizedBox(height: SarvixSpacing.md),
              const Muted(
                'Custom reports, imports and Excel or PDF exports are on the web.',
              ),
            ],
          );
        },
      ),
    );
  }
}

// --- Settings -------------------------------------------------------------------

class CashflowSettingsScreen extends ConsumerStatefulWidget {
  const CashflowSettingsScreen({super.key});

  @override
  ConsumerState<CashflowSettingsScreen> createState() =>
      _CashflowSettingsScreenState();
}

class _CashflowSettingsScreenState
    extends ConsumerState<CashflowSettingsScreen> {
  Future<void> _patch(Json patch) async {
    try {
      await ref.read(cashflowApiProvider).updateProfile(patch);
      refreshCashflow(ref);
    } on Object catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(txnError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final lookups = ref.watch(cashflowLookupsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Cashflow settings')),
      body: asyncBody(lookups, (l) {
        final currencies = {
          l.currency,
          ...(l.profile['currencies'] as List? ?? const []).cast<String>(),
          ...cashflowCurrencies,
        };
        return ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            DropdownButtonFormField<String>(
              key: const Key('cf-reporting'),
              initialValue: l.currency,
              decoration: const InputDecoration(
                labelText: 'Reporting currency',
                helperText:
                    'Totals, budgets and net worth show in this currency.',
              ),
              items: [
                for (final c in currencies)
                  DropdownMenuItem(value: c, child: Text(c)),
              ],
              onChanged: (v) {
                if (v != null) _patch({'reportingCurrency': v});
              },
            ),
            SwitchListTile(
              key: const Key('cf-privacy'),
              contentPadding: EdgeInsets.zero,
              title: const Text('Privacy mode'),
              subtitle: const Text('Hide amounts until you tap them.'),
              value: l.privacy,
              onChanged: (v) => _patch({'privacyMode': v}),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Track tax'),
              value: l.profile['taxTracking'] == true,
              onChanged: (v) => _patch({'taxTracking': v}),
            ),
            const SizedBox(height: SarvixSpacing.md),
            const Muted(
              'Exchange rates, categories, favourites, tags and recipients are managed on the web under Cashflow › Settings.',
            ),
          ],
        );
      }),
    );
  }
}
