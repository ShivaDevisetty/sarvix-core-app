import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../../api/cashflow.dart';
import '../../money/money.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/life_widgets.dart' show DateField;
import '../productivity/format.dart';
import 'shared.dart';

const _hints = {
  'split': "Only your own share counts as spending. Everyone else's share is recorded as money lent to them.",
  'transfer':
      'Moving money between your own accounts is neither income nor spending.',
  'international': 'To your own account abroad it stays in transit until you mark it received. To someone else it counts as money sent.',
  'recurring': 'Recorded now, then again on each repeat date.',
  'bill': 'Records the payment. Sarvix never moves money.',
  'subscription': 'Records the payment. Sarvix never moves money.',
  'lent': 'Not spending: it is tracked as money owed to you.',
  'borrowed': 'Not income: it is tracked as a debt.',
  'repayment': 'Only the interest part counts as spending (or income, when you are repaid).',
  'refund': "Reduces spending in the purchase's category instead of counting as income.",
};

/// Turns an API error into the words the forms show.
String txnError(Object e) {
  if (e is ApiException) {
    if (e.code == 'duplicate') return 'This is already in Cashflow.';
    if (e.code == 'rate_needed') {
      return 'No exchange rate is known for this currency yet. Enter the rate under More.';
    }
    return e.message;
  }
  return "Couldn't save. Try again.";
}

class _Person {
  final name = TextEditingController();
  final amount = TextEditingController();
  void dispose() {
    name.dispose();
    amount.dispose();
  }
}

/// One form for all 12 kinds of transaction; the fields follow the type and
/// the server turns each into the entries it needs.
class AddTransactionScreen extends ConsumerStatefulWidget {
  const AddTransactionScreen({super.key, this.type = 'expense', this.debtId});
  final String type;
  final String? debtId;

  @override
  ConsumerState<AddTransactionScreen> createState() =>
      _AddTransactionScreenState();
}

class _AddTransactionScreenState extends ConsumerState<AddTransactionScreen> {
  late String _type = widget.type;
  String _date = ymd(DateTime.now());
  String? _accountId;
  String? _toAccountId;
  String? _categoryId;
  String? _occurrenceId;
  late String? _debtId = widget.debtId;
  String? _refundOfId;
  String _frequency = 'monthly';
  String _method = 'none';
  bool _received = false;
  bool _more = false;
  bool _saving = false;
  String? _error;
  final _amount = TextEditingController();
  final _payee = TextEditingController();
  final _note = TextEditingController();
  final _toAmount = TextEditingController();
  final _fee = TextEditingController();
  final _purpose = TextEditingController();
  final _counterparty = TextEditingController();
  final _ratePct = TextEditingController();
  final _term = TextEditingController();
  final _rate = TextEditingController();
  final _tags = TextEditingController();
  final _people = [_Person()];

  // Loaded only for the types that need them.
  Json? _bills;
  Json? _debts;
  List<Json>? _purchases;

  @override
  void initState() {
    super.initState();
    _loadFor(_type);
  }

  @override
  void dispose() {
    for (final c in [
      _amount,
      _payee,
      _note,
      _toAmount,
      _fee,
      _purpose,
      _counterparty,
      _ratePct,
      _term,
      _rate,
      _tags,
    ]) {
      c.dispose();
    }
    for (final p in _people) {
      p.dispose();
    }
    super.dispose();
  }

  Future<void> _loadFor(String type) async {
    final api = ref.read(cashflowApiProvider);
    try {
      if ((type == 'bill' || type == 'subscription') && _bills == null) {
        final b = await api.bills();
        if (mounted) setState(() => _bills = b);
      }
      if (type == 'repayment' && _debts == null) {
        final d = await api.debts();
        if (mounted) setState(() => _debts = d);
      }
      if (type == 'refund' && _purchases == null) {
        final t = await api.transactions(type: 'expense');
        if (mounted) setState(() => _purchases = jsonList(t['items']));
      }
    } on Object {
      // The pickers stay empty; the form still saves without them.
    }
  }

  bool get _showCategory =>
      !const {
        'transfer',
        'lent',
        'borrowed',
        'bill',
        'subscription',
      }.contains(_type) &&
      !(_type == 'international' && _toAccountId != null);

  Future<void> _save(CashflowLookups l) async {
    final account = l.openAccounts
        .where((a) => a['id'] == _accountId)
        .firstOrNull;
    if (account == null) {
      setState(() => _error = 'Choose an account.');
      return;
    }
    final cur = account['currency']! as String;
    final amount = parseAmount(_amount.text, cur);
    if (amount == null) {
      setState(() => _error = 'Enter an amount greater than zero.');
      return;
    }
    final body = <String, Object?>{
      'type': _type,
      'date': _date,
      'accountId': _accountId,
      'amountMinor': amount,
      'payee': _payee.text.trim().isEmpty ? null : _payee.text.trim(),
      'note': _note.text.trim().isEmpty ? null : _note.text.trim(),
      'tags': [
        for (final t in _tags.text.split(','))
          if (t.trim().isNotEmpty) t.trim(),
      ],
      if (_showCategory && _categoryId != null) 'categoryId': _categoryId,
      if (_rate.text.trim().isNotEmpty) 'rate': _rate.text.trim(),
    };
    if (_type == 'split') {
      final people = _people.where((p) => p.name.text.trim().isNotEmpty);
      if (people.isEmpty) {
        setState(() => _error = 'Add who shares this.');
        return;
      }
      body['participants'] = [
        for (final p in people)
          {
            'name': p.name.text.trim(),
            'amountMinor': parseAmount(p.amount.text, cur) ?? '0',
          },
      ];
    }
    if (_type == 'transfer' || _type == 'international') {
      if (_type == 'transfer' && _toAccountId == null) {
        setState(() => _error = 'Choose the account the money goes to.');
        return;
      }
      final to = l.openAccounts
          .where((a) => a['id'] == _toAccountId)
          .firstOrNull;
      body['toAccountId'] = _toAccountId;
      if (to != null && _toAmount.text.trim().isNotEmpty) {
        body['toAmountMinor'] = parseAmount(
          _toAmount.text,
          to['currency']! as String,
        );
      }
      if (_fee.text.trim().isNotEmpty) {
        body['feeMinor'] = parseAmount(_fee.text, cur);
      }
      if (_purpose.text.trim().isNotEmpty) body['purpose'] = _purpose.text;
      body['received'] = _received;
    }
    if (_type == 'recurring') {
      body['repeat'] = {'frequency': _frequency, 'interval': 1};
    }
    if (_type == 'bill' || _type == 'subscription') {
      body['billOccurrenceId'] = _occurrenceId;
    }
    if (_type == 'lent' || _type == 'borrowed') {
      final who = _counterparty.text.trim();
      if (who.isEmpty) {
        setState(
          () => _error = _type == 'lent'
              ? 'Who did you lend to?'
              : 'Who did you borrow from?',
        );
        return;
      }
      body['counterparty'] = who;
      body['debt'] = {
        'method': _method,
        'ratePct':
            ?(_method == 'none' ||
                _method == 'fixed' ||
                _ratePct.text.trim().isEmpty
            ? null
            : _ratePct.text.trim()),
        if (_method == 'fixed' && _ratePct.text.trim().isNotEmpty)
          'fixedInterestMinor': parseAmount(_ratePct.text, cur),
        'termMonths': ?int.tryParse(_term.text.trim()),
      };
    }
    if (_type == 'repayment') {
      if (_debtId == null) {
        setState(() => _error = 'Choose the debt this repays.');
        return;
      }
      body['debtId'] = _debtId;
    }
    if (_type == 'refund' && _refundOfId != null) {
      body['refundOfId'] = _refundOfId;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref.read(cashflowApiProvider).addTransaction(body);
      refreshCashflow(ref);
      if (mounted) Navigator.of(context).pop(true);
    } on Object catch (e) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = txnError(e);
          if (e is ApiException && e.code == 'rate_needed') _more = true;
        });
      }
    }
  }

  void _splitEqually(String cur) {
    final total = parseAmount(_amount.text, cur);
    if (total == null) return;
    final parts = allocate(BigInt.parse(total), [
      for (var i = 0; i <= _people.length; i++) 1,
    ]);
    for (var i = 0; i < _people.length; i++) {
      _people[i].amount.text = fromMinor(parts[i + 1], cur);
    }
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final lookups = ref.watch(cashflowLookupsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Add transaction')),
      body: asyncBody(lookups, (l) {
        if (l.openAccounts.isEmpty) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(SarvixSpacing.xl),
              child: Text(
                'Add an account first, under Accounts, then record money in and out of it.',
                textAlign: TextAlign.center,
              ),
            ),
          );
        }
        _accountId ??= l.openAccounts.first['id']! as String;
        return _form(context, l);
      }),
    );
  }

  Widget _form(BuildContext context, CashflowLookups l) {
    final theme = Theme.of(context);
    final account = l.openAccounts.firstWhere(
      (a) => a['id'] == _accountId,
      orElse: () => l.openAccounts.first,
    );
    final cur = account['currency']! as String;
    final catKind =
        _type == 'income' ||
            (_type == 'repayment' &&
                jsonList(_debts?['items'])
                        .where((d) => d['id'] == _debtId)
                        .firstOrNull?['direction'] ==
                    'lent')
        ? 'income'
        : 'expense';
    final hint = _hints[_type];
    final accountItems = [
      for (final a in l.openAccounts)
        DropdownMenuItem(
          value: a['id']! as String,
          child: Text('${a['name']} · ${a['currency']}'),
        ),
    ];
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      children: [
        DropdownButtonFormField<String>(
          key: const Key('txn-type'),
          initialValue: _type,
          decoration: const InputDecoration(labelText: 'Type'),
          items: [
            for (final e in txnTypeLabels.entries)
              DropdownMenuItem(value: e.key, child: Text(e.value)),
          ],
          onChanged: (v) {
            if (v == null) return;
            setState(() => _type = v);
            _loadFor(v);
          },
        ),
        if (hint != null) ...[
          const SizedBox(height: SarvixSpacing.xs),
          Muted(hint),
        ],
        const SizedBox(height: SarvixSpacing.md),
        TextField(
          key: const Key('txn-amount'),
          controller: _amount,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: 'Amount', suffixText: cur),
        ),
        const SizedBox(height: SarvixSpacing.md),
        DateField(
          label: 'Date',
          value: _date,
          onChanged: (v) => setState(() => _date = v ?? _date),
        ),
        const SizedBox(height: SarvixSpacing.md),
        DropdownButtonFormField<String>(
          key: const Key('txn-account'),
          initialValue: _accountId,
          decoration: InputDecoration(
            labelText: switch (_type) {
              'income' || 'refund' || 'borrowed' => 'Into account',
              'transfer' || 'international' => 'From account',
              _ => 'Account',
            },
          ),
          items: accountItems,
          onChanged: (v) => setState(() => _accountId = v),
        ),
        if (_type == 'transfer' || _type == 'international') ...[
          const SizedBox(height: SarvixSpacing.md),
          DropdownButtonFormField<String?>(
            key: const Key('txn-to-account'),
            initialValue: _toAccountId,
            decoration: InputDecoration(
              labelText: _type == 'international'
                  ? 'To your own account (empty: to someone else)'
                  : 'To account',
            ),
            items: [
              DropdownMenuItem<String?>(
                value: null,
                child: Text(
                  _type == 'international' ? 'Someone else' : 'Choose…',
                ),
              ),
              for (final a in l.openAccounts)
                if (a['id'] != _accountId)
                  DropdownMenuItem<String?>(
                    value: a['id']! as String,
                    child: Text('${a['name']} · ${a['currency']}'),
                  ),
            ],
            onChanged: (v) => setState(() => _toAccountId = v),
          ),
          if (l.openAccounts
                  .where((a) => a['id'] == _toAccountId)
                  .firstOrNull?['currency']
              case final String toCur when toCur != cur)
            TextField(
              controller: _toAmount,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: InputDecoration(
                labelText: 'Amount received',
                suffixText: toCur,
                helperText: 'Leave empty to use the exchange rate',
              ),
            ),
          TextField(
            controller: _fee,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Fee (counts as spending)',
              suffixText: cur,
            ),
          ),
          if (_type == 'international') ...[
            TextField(
              controller: _purpose,
              decoration: const InputDecoration(labelText: 'Purpose'),
            ),
            if (_toAccountId != null)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Already received'),
                value: _received,
                onChanged: (v) => setState(() => _received = v),
              ),
          ],
        ],
        if (_type == 'bill' || _type == 'subscription') ...[
          const SizedBox(height: SarvixSpacing.md),
          DropdownButtonFormField<String?>(
            initialValue: _occurrenceId,
            decoration: const InputDecoration(labelText: 'Which bill'),
            items: [
              const DropdownMenuItem<String?>(
                value: null,
                child: Text('Not linked to a bill'),
              ),
              for (final o in jsonList(_bills?['timeline']))
                if ((o['kind'] == 'subscription') ==
                        (_type == 'subscription') &&
                    o['status'] != 'paid')
                  DropdownMenuItem<String?>(
                    value: o['id']! as String,
                    child: Text(
                      '${o['name']} · ${friendlyDate(str(o, 'dueDate'))}',
                    ),
                  ),
            ],
            onChanged: (v) => setState(() => _occurrenceId = v),
          ),
        ],
        if (_type == 'repayment') ...[
          const SizedBox(height: SarvixSpacing.md),
          DropdownButtonFormField<String?>(
            key: const Key('txn-debt'),
            initialValue: _debtId,
            decoration: const InputDecoration(labelText: 'Debt'),
            items: [
              const DropdownMenuItem<String?>(
                value: null,
                child: Text('Choose…'),
              ),
              for (final d in jsonList(_debts?['items']))
                if (d['status'] == 'open')
                  DropdownMenuItem<String?>(
                    value: d['id']! as String,
                    child: Text(
                      '${d['direction'] == 'lent' ? 'From' : 'To'} ${d['counterparty']}',
                    ),
                  ),
            ],
            onChanged: (v) => setState(() => _debtId = v),
          ),
        ],
        if (_type == 'refund') ...[
          const SizedBox(height: SarvixSpacing.md),
          DropdownButtonFormField<String?>(
            initialValue: _refundOfId,
            decoration: const InputDecoration(labelText: 'Refund of'),
            items: [
              const DropdownMenuItem<String?>(
                value: null,
                child: Text('Not linked'),
              ),
              for (final t in _purchases ?? const <Json>[])
                DropdownMenuItem<String?>(
                  value: t['id']! as String,
                  child: Text(
                    '${t['payee'] ?? 'Purchase'} · ${friendlyDate(str(t, 'date'))}',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
            ],
            onChanged: (v) => setState(() => _refundOfId = v),
          ),
        ],
        if (_type == 'lent' || _type == 'borrowed') ...[
          const SizedBox(height: SarvixSpacing.md),
          TextField(
            key: const Key('txn-counterparty'),
            controller: _counterparty,
            decoration: InputDecoration(
              labelText: _type == 'lent' ? 'Lent to' : 'Borrowed from',
            ),
          ),
          DropdownButtonFormField<String>(
            initialValue: _method,
            decoration: const InputDecoration(labelText: 'Interest'),
            items: const [
              DropdownMenuItem(value: 'none', child: Text('No interest')),
              DropdownMenuItem(value: 'simple', child: Text('Simple')),
              DropdownMenuItem(value: 'compound', child: Text('Compound')),
              DropdownMenuItem(
                value: 'reducing',
                child: Text('Reducing balance (EMI)'),
              ),
              DropdownMenuItem(value: 'fixed', child: Text('Fixed amount')),
            ],
            onChanged: (v) => setState(() => _method = v ?? 'none'),
          ),
          if (_method != 'none')
            TextField(
              controller: _ratePct,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: InputDecoration(
                labelText: _method == 'fixed'
                    ? 'Interest amount'
                    : 'Yearly rate (%)',
                suffixText: _method == 'fixed' ? cur : '%',
              ),
            ),
          TextField(
            controller: _term,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Term in months'),
          ),
        ],
        if (_type == 'split') ...[
          const SizedBox(height: SarvixSpacing.md),
          Row(
            children: [
              Expanded(
                child: Text('Shared with', style: theme.textTheme.titleSmall),
              ),
              TextButton(
                onPressed: () => _splitEqually(cur),
                child: const Text('Split equally'),
              ),
            ],
          ),
          for (final (i, p) in _people.indexed)
            Row(
              children: [
                Expanded(
                  flex: 3,
                  child: TextField(
                    key: Key('split-name-$i'),
                    controller: p.name,
                    decoration: const InputDecoration(labelText: 'Name'),
                  ),
                ),
                const SizedBox(width: SarvixSpacing.sm),
                Expanded(
                  flex: 2,
                  child: TextField(
                    key: Key('split-amount-$i'),
                    controller: p.amount,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Their share',
                      suffixText: cur,
                    ),
                  ),
                ),
              ],
            ),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => setState(() => _people.add(_Person())),
              icon: const Icon(Icons.person_add_alt),
              label: const Text('Add person'),
            ),
          ),
        ],
        if (_type == 'recurring') ...[
          const SizedBox(height: SarvixSpacing.md),
          DropdownButtonFormField<String>(
            initialValue: _frequency,
            decoration: const InputDecoration(labelText: 'Repeats'),
            items: const [
              DropdownMenuItem(value: 'weekly', child: Text('Every week')),
              DropdownMenuItem(value: 'monthly', child: Text('Every month')),
              DropdownMenuItem(value: 'yearly', child: Text('Every year')),
            ],
            onChanged: (v) => setState(() => _frequency = v ?? 'monthly'),
          ),
        ],
        if (_type != 'lent' && _type != 'borrowed' && _type != 'repayment')
          TextField(
            key: const Key('txn-payee'),
            controller: _payee,
            decoration: InputDecoration(
              labelText: _type == 'income' ? 'From' : 'Payee',
            ),
          ),
        if (_showCategory)
          DropdownButtonFormField<String?>(
            key: const Key('txn-category'),
            initialValue: _categoryId,
            decoration: const InputDecoration(labelText: 'Category'),
            items: [
              DropdownMenuItem<String?>(
                value: null,
                child: Text(
                  _type == 'refund' ? 'Same as the purchase' : 'Uncategorised',
                ),
              ),
              for (final c in l.categories)
                if (c['kind'] == catKind && c['archived'] != true)
                  DropdownMenuItem<String?>(
                    value: c['id']! as String,
                    child: Text(str(c, 'name')),
                  ),
            ],
            onChanged: (v) => setState(() => _categoryId = v),
          ),
        TextField(
          controller: _note,
          decoration: const InputDecoration(labelText: 'Note'),
          maxLines: 2,
        ),
        const SizedBox(height: SarvixSpacing.sm),
        ExpansionTile(
          key: const Key('txn-more'),
          initiallyExpanded: _more,
          tilePadding: EdgeInsets.zero,
          title: const Text('More'),
          children: [
            TextField(
              controller: _tags,
              decoration: const InputDecoration(
                labelText: 'Tags',
                helperText: 'Separate with commas',
              ),
            ),
            if (cur != l.currency)
              TextField(
                key: const Key('txn-rate'),
                controller: _rate,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: InputDecoration(
                  labelText: 'Rate: 1 $cur in ${l.currency}',
                  helperText: 'Leave empty to use the saved rate',
                ),
              ),
          ],
        ),
        if (_error != null) ...[
          const SizedBox(height: SarvixSpacing.md),
          Text(
            _error!,
            key: const Key('txn-error'),
            style: TextStyle(color: theme.colorScheme.error),
          ),
        ],
        const SizedBox(height: SarvixSpacing.lg),
        FilledButton(
          key: const Key('txn-save'),
          onPressed: _saving ? null : () => _save(l),
          child: const Text('Save'),
        ),
      ],
    );
  }
}

/// Quick Expense: an amount on a keypad, the last account, a category and
/// one tap on a favourite. Works offline like every other add.
class QuickExpenseSheet extends ConsumerStatefulWidget {
  const QuickExpenseSheet({super.key});

  @override
  ConsumerState<QuickExpenseSheet> createState() => _QuickExpenseSheetState();
}

class _QuickExpenseSheetState extends ConsumerState<QuickExpenseSheet> {
  String _typed = '';
  String? _accountId;
  String? _categoryId;
  String? _payee;
  bool _saving = false;
  String? _error;

  void _key(String k, String cur) {
    setState(() {
      _error = null;
      if (k == '⌫') {
        if (_typed.isNotEmpty) _typed = _typed.substring(0, _typed.length - 1);
        return;
      }
      if (k == '.') {
        if (currencyExponent(cur) == 0 || _typed.contains('.')) return;
        _typed = _typed.isEmpty ? '0.' : '$_typed.';
        return;
      }
      final dot = _typed.indexOf('.');
      if (dot >= 0 && _typed.length - dot > currencyExponent(cur)) return;
      if (_typed.length >= 12) return;
      _typed = _typed == '0' ? k : '$_typed$k';
    });
  }

  Future<void> _save(CashflowLookups l, String cur, {Json? favourite}) async {
    final amount =
        favourite?['amountMinor'] as String? ?? parseAmount(_typed, cur);
    final accountId = favourite?['accountId'] as String? ?? _accountId;
    if (amount == null || accountId == null) {
      setState(() => _error = 'Enter an amount.');
      return;
    }
    setState(() => _saving = true);
    try {
      await ref.read(cashflowApiProvider).addTransaction({
        'type': 'expense',
        'date': ymd(DateTime.now()),
        'accountId': accountId,
        'amountMinor': amount,
        'categoryId': favourite?['categoryId'] ?? _categoryId,
        'payee': favourite?['payee'] ?? favourite?['name'] ?? _payee,
      });
      await ref
          .read(sarvixApiProvider)
          .offline
          ?.store
          .write('cf:lastAccount', accountId);
      refreshCashflow(ref);
      if (mounted) Navigator.of(context).pop(true);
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
  void initState() {
    super.initState();
    ref.read(sarvixApiProvider).offline?.store.read('cf:lastAccount').then((v) {
      if (v != null && mounted && _accountId == null) {
        setState(() => _accountId = v);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final lookups = ref.watch(cashflowLookupsProvider);
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SizedBox(
        // Tall enough for the keypad, never taller than the screen allows.
        height: (MediaQuery.of(context).size.height * 0.85).clamp(420, 560),
        child: asyncBody(lookups, (l) {
          if (l.openAccounts.isEmpty) {
            return const Center(
              child: Text('Add an account in Cashflow first.'),
            );
          }
          if (!l.openAccounts.any((a) => a['id'] == _accountId)) {
            _accountId = l.openAccounts.first['id']! as String;
          }
          final account = l.openAccounts.firstWhere(
            (a) => a['id'] == _accountId,
          );
          return _body(context, l, account['currency']! as String);
        }),
      ),
    );
  }

  Widget _body(BuildContext context, CashflowLookups l, String cur) {
    final theme = Theme.of(context);
    final favourites = jsonList(l.profile['favourites']);
    final shown = _typed.isEmpty ? '0' : _typed;
    return Padding(
      padding: const EdgeInsets.all(SarvixSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Quick expense', style: theme.textTheme.titleMedium),
          if (favourites.isNotEmpty)
            SizedBox(
              height: 48,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  for (final f in favourites)
                    Padding(
                      padding: const EdgeInsets.only(right: SarvixSpacing.sm),
                      child: ActionChip(
                        label: Text(str(f, 'name')),
                        onPressed: _saving
                            ? null
                            : f['amountMinor'] == null
                            ? () => setState(() {
                                _categoryId = f['categoryId'] as String?;
                                _payee =
                                    f['payee'] as String? ??
                                    f['name'] as String?;
                                if (f['accountId'] case final String a) {
                                  _accountId = a;
                                }
                              })
                            : () => _save(l, cur, favourite: f),
                      ),
                    ),
                ],
              ),
            ),
          Text(
            '$shown $cur',
            key: const Key('quick-amount'),
            textAlign: TextAlign.center,
            style: theme.textTheme.displaySmall,
          ),
          Row(
            children: [
              Expanded(
                child: DropdownButton<String>(
                  isExpanded: true,
                  value: _accountId,
                  items: [
                    for (final a in l.openAccounts)
                      DropdownMenuItem(
                        value: a['id']! as String,
                        child: Text(str(a, 'name')),
                      ),
                  ],
                  onChanged: (v) => setState(() {
                    _accountId = v;
                    _typed = '';
                  }),
                ),
              ),
              const SizedBox(width: SarvixSpacing.sm),
              Expanded(
                child: DropdownButton<String?>(
                  isExpanded: true,
                  value: _categoryId,
                  hint: const Text('Category'),
                  items: [
                    const DropdownMenuItem<String?>(
                      value: null,
                      child: Text('Uncategorised'),
                    ),
                    for (final c in l.categories)
                      if (c['kind'] == 'expense' && c['archived'] != true)
                        DropdownMenuItem<String?>(
                          value: c['id']! as String,
                          child: Text(str(c, 'name')),
                        ),
                  ],
                  onChanged: (v) => setState(() => _categoryId = v),
                ),
              ),
            ],
          ),
          // Rows rather than a grid, so every key is built and fits the sheet.
          Expanded(
            child: Column(
              children: [
                for (final row in const [
                  ['1', '2', '3'],
                  ['4', '5', '6'],
                  ['7', '8', '9'],
                  ['.', '0', '⌫'],
                ])
                  Expanded(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (final k in row)
                          Expanded(
                            child: TextButton(
                              key: Key('key-$k'),
                              onPressed: () => _key(k, cur),
                              child: Text(
                                k,
                                semanticsLabel: k == '⌫' ? 'Delete' : null,
                                style: theme.textTheme.titleLarge,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          if (_error != null)
            Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
          FilledButton(
            key: const Key('quick-save'),
            onPressed: _saving ? null : () => _save(l, cur),
            child: const Text('Add expense'),
          ),
        ],
      ),
    );
  }
}
