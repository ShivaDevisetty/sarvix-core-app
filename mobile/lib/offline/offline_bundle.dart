import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/api_client.dart';
import '../api/cashflow.dart';
import '../api/files.dart';
import '../api/life.dart';
import '../api/productivity.dart';
import '../api/vault.dart';
import '../modules/productivity/format.dart';

/// Reads fetched ahead of time so each module opens offline without having
/// been visited first. They go through the same API methods the screens use,
/// so the saved copies are found under the same paths.
Future<void> prewarmApp(WidgetRef ref, {DateTime? now}) async {
  final api = ref.read(sarvixApiProvider);
  final engine = api.offline;
  if (engine == null) return;
  final today = now ?? DateTime.now();
  final p = ref.read(productivityApiProvider);
  final life = ref.read(lifeApiProvider);
  final files = ref.read(filesApiProvider);
  final vault = ref.read(vaultApiProvider);
  final cf = ref.read(cashflowApiProvider);
  final day = ymd(today);
  final month = DateTime(today.year, today.month);

  Future<void> quiet(Future<Object?> Function() read) async {
    try {
      await read();
    } on Object {
      // A module that fails (not set up, offline) is simply skipped.
    }
  }

  await quiet(p.home);
  await quiet(() => p.notes());
  for (final view in TaskView.values) {
    await quiet(() => p.tasks(view));
  }
  await quiet(p.calendars);
  for (var i = -1; i <= 2; i++) {
    final from = DateTime(month.year, month.month + i);
    final to = DateTime(month.year, month.month + i + 1);
    await quiet(() => p.occurrences(ymd(from), ymd(to)));
  }
  await quiet(p.notifications);
  await quiet(() => files.status());
  await quiet(() => files.list());
  await quiet(vault.status);
  await quiet(vault.items);
  await quiet(vault.documents);
  await quiet(life.fitnessOverview);
  await quiet(life.profile);
  await quiet(() => life.foodEntries(day));
  await quiet(() => life.water(day));
  await quiet(life.bodyEntries);
  await quiet(() => life.workouts(from: addDaysYmd(day, -120), to: day));
  await quiet(life.journeyOverview);
  // Cashflow: what Quick Expense and the lists need. Balances shown offline
  // are the last ones fetched and update when the phone reconnects.
  await quiet(cf.overview);
  await quiet(cf.profile);
  await quiet(cf.accounts);
  await quiet(cf.categories);
  await quiet(() => cf.transactions());
  await quiet(cf.budgets);
  await quiet(cf.bills);
  await quiet(cf.debts);
  await quiet(cf.wealthOverview);
  await quiet(cf.assets);
  try {
    final overview = await life.travelOverview();
    for (final key in ['current', 'upcoming']) {
      for (final t in (overview[key] as List<Object?>? ?? const [])) {
        final id = (t as Map?)?['id'];
        if (id is String) await quiet(() => life.tripSummary(id));
      }
    }
  } on Object {
    // skipped
  }
  await engine.markPrewarmed();
  await engine.refreshStatus();
}
