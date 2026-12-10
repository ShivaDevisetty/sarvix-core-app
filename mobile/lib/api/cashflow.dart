import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api_client.dart';
import 'life.dart' show Json, jsonList;

export 'life.dart' show Json, jsonList, str;

// Calls for Cashflow and Wealth (contract/openapi.json, docs/adr/0020-0021).
// Amounts are minor units sent as strings, so they stay exact.

class CashflowApi {
  CashflowApi(this._api);
  final SarvixApi _api;

  static String _q(Map<String, String?> params) {
    final entries = params.entries.where(
      (e) => e.value != null && e.value!.isNotEmpty,
    );
    if (entries.isEmpty) return '';
    return '?${entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value!)}').join('&')}';
  }

  Future<List<Json>> _items(String path) async =>
      jsonList((await _api.call('GET', path))['items']);

  static const _c = '/api/v1/cashflow';
  static const _w = '/api/v1/wealth';

  // --- Cashflow ---------------------------------------------------------------

  Future<Json> overview() => _api.call('GET', '$_c/overview');

  Future<Json> profile() => _api.call('GET', '$_c/profile');
  Future<Json> updateProfile(Json patch) =>
      _api.call('PATCH', '$_c/profile', body: patch);

  Future<Json> accounts() => _api.call('GET', '$_c/accounts');
  Future<Json> createAccount(Json body) =>
      _api.call('POST', '$_c/accounts', body: body);
  Future<Json> updateAccount(String id, Json patch) =>
      _api.call('PATCH', '$_c/accounts/$id', body: patch);

  Future<List<Json>> categories() => _items('$_c/categories');

  Future<Json> transactions({
    String? q,
    String? accountId,
    String? categoryId,
    String? type,
    String? from,
    String? to,
    String? tripId,
    String? cursor,
  }) => _api.call(
    'GET',
    '$_c/transactions${_q({'q': q, 'accountId': accountId, 'categoryId': categoryId, 'type': type, 'from': from, 'to': to, 'tripId': tripId, 'cursor': cursor})}',
  );
  Future<Json> transaction(String id) =>
      _api.call('GET', '$_c/transactions/$id');
  Future<Json> addTransaction(Json body) =>
      _api.call('POST', '$_c/transactions', body: body);
  Future<Json> updateTransaction(String id, Json patch) =>
      _api.call('PATCH', '$_c/transactions/$id', body: patch);
  Future<void> deleteTransaction(String id) =>
      _api.call('DELETE', '$_c/transactions/$id');
  Future<Json> receive(String id, String date, String? amountMinor) =>
      _api.call(
        'POST',
        '$_c/transactions/$id/receive',
        body: {'date': date, 'amountMinor': ?amountMinor},
      );

  Future<Json> rate(String from, String to, String date) => _api.call(
    'GET',
    '$_c/rates${_q({'from': from, 'to': to, 'date': date})}',
  );

  Future<List<Json>> budgets() => _items('$_c/budgets');
  Future<Json> safeToSpend() => _api.call('GET', '$_c/safe-to-spend');
  Future<Json> forecast() => _api.call('GET', '$_c/forecast');
  Future<Json> afford(String amountMinor) =>
      _api.call('POST', '$_c/afford', body: {'amountMinor': amountMinor});

  Future<Json> bills() => _api.call('GET', '$_c/bills');
  Future<Json> createBill(Json body) =>
      _api.call('POST', '$_c/bills', body: body);
  Future<Json> payOccurrence(String id, Json body) =>
      _api.call('POST', '$_c/occurrences/$id/pay', body: body);
  Future<Json> skipOccurrence(String id) =>
      _api.call('POST', '$_c/occurrences/$id/skip');

  Future<Json> debts() => _api.call('GET', '$_c/debts');
  Future<Json> debt(String id) => _api.call('GET', '$_c/debts/$id');
  Future<Json> debtSchedule(String id, {String? paymentMinor}) => _api.call(
    'GET',
    '$_c/debts/$id/schedule${_q({'payment': paymentMinor})}',
  );
  Future<Json> reminder(String id) =>
      _api.call('POST', '$_c/debts/$id/reminder');

  Future<Json> insights({String? from, String? to}) =>
      _api.call('GET', '$_c/insights${_q({'from': from, 'to': to})}');

  // --- Wealth -----------------------------------------------------------------

  Future<Json> wealthOverview() => _api.call('GET', '$_w/overview');
  Future<List<Json>> assets() => _items('$_w/assets');
  Future<Json> createAsset(Json body) =>
      _api.call('POST', '$_w/assets', body: body);
  Future<Json> addValuation(String id, String date, String valueMinor) =>
      _api.call(
        'POST',
        '$_w/assets/$id/valuations',
        body: {'date': date, 'valueMinor': valueMinor},
      );
  Future<List<Json>> liabilities() => _items('$_w/liabilities');
  Future<Json> snapshot() => _api.call('POST', '$_w/snapshots');
}

final cashflowApiProvider = Provider<CashflowApi>(
  (ref) => CashflowApi(ref.watch(sarvixApiProvider)),
);

final cashflowOverviewProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(cashflowApiProvider).overview(),
);

/// The profile, accounts and categories every Cashflow form needs.
class CashflowLookups {
  const CashflowLookups(this.profile, this.accounts, this.categories);
  final Json profile;
  final List<Json> accounts;
  final List<Json> categories;

  String get currency => profile['reportingCurrency']! as String;
  bool get privacy => profile['privacyMode'] == true;
  List<Json> get openAccounts =>
      accounts.where((a) => a['archived'] != true).toList();

  String accountName(String? id) =>
      accounts.where((a) => a['id'] == id).firstOrNull?['name'] as String? ??
      'Account';
  String categoryName(String? id) => id == null
      ? 'Uncategorised'
      : categories.where((c) => c['id'] == id).firstOrNull?['name']
                as String? ??
            'Category';
}

final cashflowLookupsProvider = FutureProvider.autoDispose<CashflowLookups>((
  ref,
) async {
  final api = ref.watch(cashflowApiProvider);
  final profile = await api.profile();
  final accounts = jsonList((await api.accounts())['items']);
  final categories = await api.categories();
  return CashflowLookups(profile, accounts, categories);
});

final budgetsProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(cashflowApiProvider).budgets(),
);
final billsProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(cashflowApiProvider).bills(),
);
final debtsProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(cashflowApiProvider).debts(),
);
final wealthOverviewProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(cashflowApiProvider).wealthOverview(),
);
final assetsProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(cashflowApiProvider).assets(),
);
