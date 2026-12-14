import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/cashflow.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/life_widgets.dart' show StatGrid;
import '../productivity/format.dart';
import '../wealth/wealth_screen.dart';
import 'lists.dart';
import 'shared.dart';
import 'txn_form.dart';

/// Opens the Add Transaction form; true when something was saved.
Future<bool> openAddTransaction(
  BuildContext context, {
  String type = 'expense',
  String? debtId,
}) async =>
    await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => AddTransactionScreen(type: type, debtId: debtId),
      ),
    ) ==
    true;

/// Opens Quick Expense from the tab, a link, shortcut, widget or tile.
Future<void> openQuickExpense(BuildContext context) =>
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const QuickExpenseSheet(),
    );

/// The Cashflow tab: this month, safe to spend, bills due, budgets, recent
/// entries, and the way into every Cashflow and Wealth page.
class CashflowScreen extends ConsumerWidget {
  const CashflowScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    watchMoneyFormat(ref);
    final overview = ref.watch(cashflowOverviewProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Cashflow'),
        actions: [
          IconButton(
            key: const Key('cashflow-search'),
            tooltip: 'Transactions',
            icon: const Icon(Icons.search),
            onPressed: () => _push(context, const TransactionsScreen()),
          ),
          IconButton(
            key: const Key('cashflow-settings'),
            tooltip: 'Cashflow settings',
            icon: const Icon(Icons.tune),
            onPressed: () => _push(context, const CashflowSettingsScreen()),
          ),
        ],
      ),
      floatingActionButton: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          FloatingActionButton.small(
            key: const Key('cashflow-quick'),
            heroTag: 'cf-quick',
            tooltip: 'Quick expense',
            onPressed: () => openQuickExpense(context),
            child: const Icon(Icons.bolt),
          ),
          const SizedBox(height: SarvixSpacing.sm),
          FloatingActionButton.extended(
            key: const Key('cashflow-add'),
            heroTag: 'cf-add',
            icon: const Icon(Icons.add),
            label: const Text('Add'),
            onPressed: () => openAddTransaction(context),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(cashflowOverviewProvider.future),
        child: asyncBody(overview, (o) => _body(context, ref, o)),
      ),
    );
  }

  static Future<void> _push(BuildContext context, Widget page) =>
      Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page));

  Widget _body(BuildContext context, WidgetRef ref, Json o) {
    final theme = Theme.of(context);
    final cur = o['currency']! as String;
    final privacy = o['privacyMode'] == true;
    final month = o['month']! as Json;
    final safe = o['safeToSpend']! as Json;
    final missing = (o['missingRates'] as List<Object?>? ?? const [])
        .cast<String>();
    Widget amount(Object? v, {bool sign = false}) => Amount(
      v,
      cur,
      privacy: privacy,
      sign: sign,
      style: theme.textTheme.titleLarge,
    );
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        140,
      ),
      children: [
        if (o['accounts'] == 0)
          Card(
            child: ListTile(
              key: const Key('cashflow-first-account'),
              leading: const Icon(Icons.account_balance_outlined),
              title: const Text('Add your first account'),
              subtitle: const Text(
                'A bank account, cash, a card or a wallet. Balances are worked out from what you record.',
              ),
              onTap: () => _push(context, const AccountsScreen()),
            ),
          ),
        if (missing.isNotEmpty)
          Card(
            child: ListTile(
              leading: const Icon(Icons.currency_exchange),
              title: Text('No rate yet for ${missing.join(', ')}'),
              subtitle: const Text(
                'Add a rate on the web under Cashflow › Settings › Rates, or enter it on the transaction.',
              ),
            ),
          ),
        StatGrid(
          tiles: [
            _Tile('Spent this month', amount(month['expense'])),
            _Tile('Income this month', amount(month['income'])),
            _Tile(
              'Safe to spend',
              amount(safe['safeMinor']),
              note: privacy
                  ? 'until ${friendlyDate(str(safe, 'until'))}'
                  : '${cash(safe['dailyMinor'], cur)} a day until ${friendlyDate(str(safe, 'until'))}',
            ),
            _Tile('Cash and bank', amount(o['cashMinor'])),
            if (big(o['inTransitMinor']) != BigInt.zero)
              _Tile('In transit', amount(o['inTransitMinor'])),
            if (big(o['cardsMinor']) != BigInt.zero)
              _Tile('Owed on cards', amount(o['cardsMinor'])),
          ],
        ),
        const SizedBox(height: SarvixSpacing.lg),
        Card(
          child: Column(
            children: [
              for (final (key, icon, title, page) in [
                (
                  'cf-transactions',
                  Icons.receipt_long_outlined,
                  'Transactions',
                  const TransactionsScreen() as Widget,
                ),
                (
                  'cf-accounts',
                  Icons.account_balance_outlined,
                  'Accounts',
                  const AccountsScreen(),
                ),
                (
                  'cf-budgets',
                  Icons.pie_chart_outline,
                  'Budgets',
                  const BudgetsScreen(),
                ),
                (
                  'cf-bills',
                  Icons.event_repeat_outlined,
                  'Bills and subscriptions',
                  const BillsScreen(),
                ),
                (
                  'cf-debts',
                  Icons.handshake_outlined,
                  'Debts and shared money',
                  const DebtsScreen(),
                ),
                (
                  'cf-insights',
                  Icons.insights_outlined,
                  'Insights',
                  const InsightsScreen(),
                ),
                (
                  'cf-wealth',
                  Icons.trending_up,
                  'Wealth',
                  const WealthScreen(),
                ),
              ])
                ListTile(
                  key: Key(key),
                  leading: Icon(icon),
                  title: Text(title),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () async {
                    await _push(context, page);
                    ref.invalidate(cashflowOverviewProvider);
                  },
                ),
            ],
          ),
        ),
        if (jsonList(o['billsDue']).isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.lg),
          Text('Bills due', style: theme.textTheme.titleMedium),
          for (final b in jsonList(o['billsDue']))
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                b['overdue'] == true ? Icons.error_outline : Icons.event,
                color: b['overdue'] == true ? theme.colorScheme.error : null,
              ),
              title: Text(str(b, 'name')),
              subtitle: Text(
                '${b['overdue'] == true ? 'Overdue · ' : ''}${friendlyDate(str(b, 'dueDate'))}',
              ),
              trailing: b['expectedMinor'] == null
                  ? null
                  : Amount(
                      b['expectedMinor'],
                      str(b, 'currency'),
                      privacy: privacy,
                    ),
              onTap: () => _push(context, const BillsScreen()),
            ),
        ],
        if (jsonList(o['budgets']).isNotEmpty) ...[
          const SizedBox(height: SarvixSpacing.lg),
          Text('Budgets', style: theme.textTheme.titleMedium),
          const SizedBox(height: SarvixSpacing.sm),
          for (final b in jsonList(o['budgets']))
            Padding(
              padding: const EdgeInsets.only(bottom: SarvixSpacing.md),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(str(b, 'name')),
                  Meter(
                    pct: (b['pct'] as num?)?.toInt() ?? 0,
                    label: privacy
                        ? 'left this period'
                        : '${cash(b['remainingMinor'], str(b, 'currency'))} left',
                  ),
                ],
              ),
            ),
        ],
        const SizedBox(height: SarvixSpacing.lg),
        Text('Recent', style: theme.textTheme.titleMedium),
        if (jsonList(o['recent']).isEmpty)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: SarvixSpacing.md),
            child: Muted('Nothing recorded yet.'),
          ),
        for (final t in jsonList(o['recent']))
          TxnTile(txn: t, privacy: privacy),
      ],
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile(this.label, this.value, {this.note});
  final String label;
  final Widget value;
  final String? note;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(SarvixSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Muted(label),
            const SizedBox(height: SarvixSpacing.xs),
            DefaultTextStyle.merge(
              style: theme.textTheme.titleLarge,
              child: OneLine(child: value),
            ),
            if (note != null) Muted(note!),
          ],
        ),
      ),
    );
  }
}
