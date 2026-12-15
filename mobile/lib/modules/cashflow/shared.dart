import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../../api/cashflow.dart';
import '../../money/money.dart';
import '../../theme/app_theme.dart';
import '../../theme/tokens.g.dart';
import '../auth/auth_controller.dart';

/// Currencies offered in Cashflow pickers; the profile's own come first.
const cashflowCurrencies = [
  'INR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'SGD', 'AUD', 'CAD', 'JPY', //
  'CHF', 'CNY', 'NZD', 'ZAR', 'THB', 'VND', 'KWD', 'QAR', 'MYR', 'SEK',
];

const accountTypeLabels = {
  'bank': 'Bank account',
  'cash': 'Cash',
  'savings': 'Savings',
  'credit_card': 'Credit card',
  'wallet': 'Wallet',
  'other': 'Other',
};

const txnTypeLabels = {
  'expense': 'Purchase / Expense',
  'income': 'Income',
  'split': 'Split / Group Expense',
  'transfer': 'Account Transfer',
  'international': 'International Transfer',
  'recurring': 'Recurring Expense',
  'bill': 'Bill Payment',
  'subscription': 'Subscription Payment',
  'lent': 'Money Lent',
  'borrowed': 'Money Borrowed',
  'repayment': 'Debt Repayment',
  'refund': 'Refund',
};

const _symbols = {'USD': r'$', 'EUR': '€', 'GBP': '£', 'INR': '₹', 'JPY': '¥'};

/// True when the region groups digits as 12,34,567 (lakh and crore).
/// Set by [watchMoneyFormat].
bool _lakhGrouping = false;

/// Applies the user's region to [cash] and rebuilds the caller when it changes.
void watchMoneyFormat(WidgetRef ref) {
  final locale = ref.watch(
    authControllerProvider.select((s) => s.value?.settings.locale),
  );
  _lakhGrouping = locale?.endsWith('-IN') ?? false;
}

final _thousands = RegExp(r'\B(?=(\d{3})+(?!\d))');
final _lakhs = RegExp(r'\B(?=(\d{2})*\d{3}(?!\d))');

/// Digits with group separators: 1,234,567, or 12,34,567 when [lakh].
String groupDigits(String whole, {required bool lakh}) =>
    whole.replaceAllMapped(lakh ? _lakhs : _thousands, (_) => ',');

/// Exact "₹1,234.50" text for minor units given as a string or BigInt.
/// [sign] adds "+" to positive amounts.
String cash(Object? minor, String currency, {bool sign = false}) {
  final value = minor is BigInt
      ? minor
      : BigInt.tryParse('${minor ?? 0}') ?? BigInt.zero;
  final plain = fromMinor(value.abs(), currency);
  final parts = plain.split('.');
  final whole = groupDigits(parts[0], lakh: _lakhGrouping);
  final text = parts.length > 1 ? '$whole.${parts[1]}' : whole;
  final symbol = _symbols[currency];
  final body = symbol == null ? '$text $currency' : '$symbol$text';
  if (value.isNegative) return '−$body';
  return sign && value > BigInt.zero ? '+$body' : body;
}

/// Typed amount to a minor-units string, or null when it isn't a valid,
/// positive amount for [currency].
String? parseAmount(String text, String currency) {
  try {
    final v = toMinor(text.replaceAll(',', '').trim(), currency);
    return v > BigInt.zero ? v.toString() : null;
  } on RangeError {
    return null;
  }
}

BigInt big(Object? minor) => BigInt.tryParse('${minor ?? 0}') ?? BigInt.zero;

/// An amount that privacy mode hides until tapped.
class Amount extends StatefulWidget {
  const Amount(
    this.minor,
    this.currency, {
    super.key,
    required this.privacy,
    this.sign = false,
    this.style,
    this.colorBySign = false,
  });
  final Object? minor;
  final String currency;
  final bool privacy;
  final bool sign;
  final bool colorBySign;
  final TextStyle? style;

  @override
  State<Amount> createState() => _AmountState();
}

class _AmountState extends State<Amount> {
  bool _shown = false;

  @override
  Widget build(BuildContext context) {
    final hidden = widget.privacy && !_shown;
    final colors = Theme.of(context).colorScheme;
    final v = big(widget.minor);
    final color = widget.colorBySign && !hidden
        ? (v.isNegative ? colors.error : null)
        : null;
    final text = Text(
      hidden ? '•••••' : cash(v, widget.currency, sign: widget.sign),
      style: SarvixTheme.figures(widget.style).copyWith(color: color),
      semanticsLabel: hidden ? 'Hidden amount, tap to show' : null,
    );
    if (!widget.privacy) return text;
    return GestureDetector(
      onTap: () => setState(() => _shown = !_shown),
      child: text,
    );
  }
}

/// Keeps a figure on one line, shrinking it when the space is narrow.
class OneLine extends StatelessWidget {
  const OneLine({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => FittedBox(
    fit: BoxFit.scaleDown,
    alignment: AlignmentDirectional.centerStart,
    child: child,
  );
}

/// Loading, error and data states for Cashflow screens.
Widget asyncBody<T>(
  AsyncValue<T> value,
  Widget Function(T data) builder, {
  String what = 'Cashflow',
}) => switch (value) {
  AsyncData(:final value) => builder(value),
  AsyncError(:final error) => Center(
    child: Padding(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      child: Text(
        error is ApiException
            ? error.message
            : "Couldn't load $what. Pull to try again.",
        textAlign: TextAlign.center,
      ),
    ),
  ),
  _ => const Center(child: CircularProgressIndicator()),
};

/// A short muted line under a heading.
class Muted extends StatelessWidget {
  const Muted(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Text(
      text,
      style: theme.textTheme.bodySmall?.copyWith(
        color: theme.colorScheme.onSurfaceVariant,
      ),
    );
  }
}

/// A slim progress bar with a label; turns the error colour past 100%.
class Meter extends StatelessWidget {
  const Meter({super.key, required this.pct, required this.label});
  final int pct;
  final String label;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Semantics(
      label: '$label, $pct percent used',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: (pct.clamp(0, 100)) / 100,
              minHeight: 8,
              color: pct >= 100
                  ? colors.error
                  : (pct >= 80 ? colors.tertiary : colors.primary),
            ),
          ),
          const SizedBox(height: SarvixSpacing.xs),
          Muted('$pct% used · $label'),
        ],
      ),
    );
  }
}

/// Refreshes the Cashflow overview and lists after a change.
void refreshCashflow(WidgetRef ref) {
  ref
    ..invalidate(cashflowOverviewProvider)
    ..invalidate(cashflowLookupsProvider)
    ..invalidate(budgetsProvider)
    ..invalidate(billsProvider)
    ..invalidate(debtsProvider)
    ..invalidate(wealthOverviewProvider);
}
