import 'package:material_ui/material_ui.dart';

import '../money/money.dart';
import '../modules/productivity/format.dart';
import '../theme/tokens.g.dart';

/// Small labelled number used across Fitness, Travel and My Journey.
class StatTile extends StatelessWidget {
  const StatTile({
    super.key,
    required this.label,
    required this.value,
    this.note,
  });
  final String label;
  final String value;
  final String? note;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(SarvixSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: muted),
            const SizedBox(height: SarvixSpacing.xs),
            Text(value, style: theme.textTheme.titleLarge),
            if (note != null) Text(note!, style: muted),
          ],
        ),
      ),
    );
  }
}

/// Two-column grid of [StatTile]s.
class StatGrid extends StatelessWidget {
  const StatGrid({super.key, required this.tiles});
  final List<Widget> tiles;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final w = (box.maxWidth - SarvixSpacing.sm) / 2;
      return Wrap(
        spacing: SarvixSpacing.sm,
        runSpacing: SarvixSpacing.sm,
        children: [for (final t in tiles) SizedBox(width: w, child: t)],
      );
    },
  );
}

/// A date shown as a button that opens the date picker. [value] is YYYY-MM-DD.
class DateField extends StatelessWidget {
  const DateField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.clearable = false,
  });
  final String label;
  final String? value;
  final ValueChanged<String?> onChanged;
  final bool clearable;

  @override
  Widget build(BuildContext context) => InputDecorator(
    decoration: InputDecoration(
      labelText: label,
      suffixIcon: clearable && value != null
          ? IconButton(
              tooltip: 'Clear',
              icon: const Icon(Icons.close),
              onPressed: () => onChanged(null),
            )
          : null,
    ),
    child: InkWell(
      onTap: () async {
        final initial = value == null ? DateTime.now() : parseYmd(value!);
        final picked = await showDatePicker(
          context: context,
          initialDate: initial,
          firstDate: DateTime(1900),
          lastDate: DateTime(2200),
        );
        if (picked != null) onChanged(ymd(picked));
      },
      child: Text(value == null ? 'Not set' : friendlyDate(value!)),
    ),
  );
}

/// "¥4,500" style text for minor units; the currency code when the symbol is
/// not one of the common ones.
String money(num minor, String currency) {
  final plain = fromMinor(BigInt.from(minor.round()), currency);
  final parts = plain.split('.');
  final whole = parts[0].replaceAllMapped(
    RegExp(r'\B(?=(\d{3})+(?!\d))'),
    (_) => ',',
  );
  final text = parts.length > 1 ? '$whole.${parts[1]}' : whole;
  const symbols = {'USD': r'$', 'EUR': '€', 'GBP': '£', 'INR': '₹', 'JPY': '¥'};
  final symbol = symbols[currency];
  return symbol == null ? '$text $currency' : '$symbol$text';
}

/// Typed amount to minor units, or null when it isn't a valid amount.
int? parseMinor(String text, String currency) {
  try {
    final v = toMinor(text.replaceAll(',', ''), currency);
    return v.isNegative ? null : v.toInt();
  } on RangeError {
    return null;
  }
}

/// Grouped integer, "12,345".
String grouped(num v) => v.round().toString().replaceAllMapped(
  RegExp(r'\B(?=(\d{3})+(?!\d))'),
  (_) => ',',
);

const travelCurrencies = [
  'EUR', 'USD', 'GBP', 'INR', 'JPY', 'AUD', 'CAD', 'CHF', 'CNY', 'SGD', //
  'AED', 'THB', 'NZD', 'ZAR', 'SEK', 'NOK', 'DKK', 'MXN', 'BRL', 'KRW',
];
