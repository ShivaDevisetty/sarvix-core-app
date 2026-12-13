import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../auth/auth_controller.dart';

// Date and time display for the productivity screens. Local dates travel as
// `YYYY-MM-DD` and local times as `HH:MM`; instants arrive in UTC and are
// shown in the device's time zone.

const _weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const _months = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', //
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const _monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June', //
  'July', 'August', 'September', 'October', 'November', 'December',
];

String _two(int n) => n.toString().padLeft(2, '0');

/// `YYYY-MM-DD` for a calendar day.
String ymd(DateTime d) => '${d.year}-${_two(d.month)}-${_two(d.day)}';

/// Parses `YYYY-MM-DD` as a local calendar day.
DateTime parseYmd(String s) {
  final p = s.split('-').map(int.parse).toList();
  return DateTime(p[0], p[1], p[2]);
}

String addDaysYmd(String s, int days) {
  final d = parseYmd(s);
  return ymd(DateTime(d.year, d.month, d.day + days));
}

/// "Today", "Tomorrow", "Yesterday", or e.g. "Mon 14 Dec".
String friendlyDate(String date, {DateTime? now}) {
  final today = ymd(now ?? DateTime.now());
  if (date == today) return 'Today';
  if (date == addDaysYmd(today, 1)) return 'Tomorrow';
  if (date == addDaysYmd(today, -1)) return 'Yesterday';
  final d = parseYmd(date);
  final year = d.year == parseYmd(today).year ? '' : ' ${d.year}';
  return '${_weekdays[d.weekday - 1]} ${d.day} ${_months[d.month - 1]}$year';
}

String monthTitle(DateTime d) => '${_monthNames[d.month - 1]} ${d.year}';

/// `HH:MM` shown in the account's 12- or 24-hour format.
String clockText(String hhmm, {required bool twelveHour}) {
  if (!twelveHour) return hhmm;
  final h = int.parse(hhmm.substring(0, 2));
  final suffix = h < 12 ? 'AM' : 'PM';
  final h12 = h % 12 == 0 ? 12 : h % 12;
  return '$h12:${hhmm.substring(3)} $suffix';
}

String clockOf(DateTime t, {required bool twelveHour}) =>
    clockText('${_two(t.hour)}:${_two(t.minute)}', twelveHour: twelveHour);

/// "Today 1:24 PM" style label for an instant.
String instantLabel(DateTime t, {required bool twelveHour, DateTime? now}) =>
    '${friendlyDate(ymd(t), now: now)} ${clockOf(t, twelveHour: twelveHour)}';

/// Whether the signed-in account uses a 12-hour clock.
final twelveHourProvider = Provider<bool>(
  (ref) =>
      ref.watch(authControllerProvider).value?.settings.timeFormat == '12h',
);

/// Swatch for a note or calendar colour name from the API.
Color swatch(String name, ColorScheme scheme) => switch (name) {
  'red' => const Color(0xFFEF4444),
  'orange' => const Color(0xFFF97316),
  'yellow' => const Color(0xFFEAB308),
  'green' => const Color(0xFF22C55E),
  'teal' => const Color(0xFF14B8A6),
  'blue' => const Color(0xFF3B82F6),
  'purple' => const Color(0xFFA855F7),
  'pink' => const Color(0xFFEC4899),
  'gray' => const Color(0xFF6B7280),
  _ => scheme.outlineVariant,
};

/// Markdown reduced to plain text for list previews.
String plainText(String markdown) => markdown
    .replaceAll(
      RegExp(r'^\s{0,3}(#{1,6}|[-*+]|\d+\.|>)\s+', multiLine: true),
      '',
    )
    .replaceAllMapped(RegExp(r'\[([^\]]*)\]\([^)]*\)'), (m) => m[1]!)
    .replaceAllMapped(RegExp(r'(\*\*|__|\*|_|~~|`)(.+?)\1'), (m) => m[2]!)
    .replaceAll(RegExp(r'\s+'), ' ')
    .trim();

/// Shows [error] in a snack bar.
void showError(BuildContext context, Object error) {
  if (!context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(
        error is ApiException
            ? error.message
            : 'Something went wrong. Try again.',
      ),
    ),
  );
}
