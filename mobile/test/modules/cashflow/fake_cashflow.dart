import 'package:http/http.dart' as http;
import 'package:sarvix_core/modules/cashflow/logic.dart' as logic;

typedef Json = Map<String, Object?>;

/// In-memory Cashflow and Wealth for widget tests. Shapes follow
/// web/src/contract/{cashflow,wealth}.ts closely enough to drive the screens;
/// counting uses the same rules as the server (lib/modules/cashflow/logic.dart).
/// Everything is in INR, so no conversion is needed.
class FakeCashflow {
  static const today = '2026-12-10';
  static const stamp = '2026-12-10T09:00:00.000Z';
  int _ids = 0;
  String _id(String p) => '$p${++_ids}';

  Json profile = {
    'reportingCurrency': 'INR',
    'currencies': ['INR'],
    'fyStartMonth': 4,
    'privacyMode': false,
    'taxTracking': false,
    'paymentMethods': ['UPI', 'Card', 'Cash'],
    'favourites': <Json>[
      {
        'id': 'fav1',
        'name': 'Coffee',
        'amountMinor': '15000',
        'accountId': null,
        'categoryId': 'cat-food',
        'payee': 'Coffee',
      },
    ],
    'watchlist': <Json>[],
  };
  final accounts = <Json>[];
  final categories = <Json>[
    {'id': 'cat-food', 'name': 'Food', 'kind': 'expense', 'archived': false},
    {'id': 'cat-salary', 'name': 'Salary', 'kind': 'income', 'archived': false},
  ];
  final txns = <Json>[];
  final debts = <Json>[];
  final assets = <Json>[];
  final bills = <Json>[];
  final occurrences = <Json>[];
  int snapshots = 0;

  Json addAccount(String name, {String opening = '0', String type = 'bank'}) {
    final a = <String, Object?>{
      'id': _id('acc'),
      'name': name,
      'type': type,
      'currency': 'INR',
      'openingMinor': opening,
      'archived': false,
      'createdAt': stamp,
      'updatedAt': stamp,
    };
    accounts.add(a);
    return a;
  }

  Json addBill(String name, String amountMinor, String due) {
    final b = <String, Object?>{
      'id': _id('bill'),
      'name': name,
      'kind': 'bill',
      'currency': 'INR',
      'amountMinor': amountMinor,
      'frequency': 'monthly',
      'nextDue': due,
      'status': 'active',
    };
    bills.add(b);
    occurrences.add({
      'id': _id('occ'),
      'billId': b['id'],
      'dueDate': due,
      'expectedMinor': amountMinor,
      'paidMinor': '0',
      'status': 'unpaid',
      'overdue': due.compareTo(today) < 0,
      'name': name,
      'kind': 'bill',
      'currency': 'INR',
    });
    return b;
  }

  BigInt _b(Object? v) => BigInt.parse('${v ?? 0}');

  List<Json> get _live => txns.where((t) => t['deletedAt'] == null).toList();

  logic.Entry _entry(Json t) => logic.Entry(
    type: t['type']! as String,
    role: t['role']! as String,
    amount: _b(t['amountMinor']),
    reporting: _b(t['reportingMinor']),
    personal: t['personalMinor'] == null ? null : _b(t['personalMinor']),
    status: t['status']! as String,
    categoryId: t['categoryId'] as String?,
  );

  Json _account(Json a) {
    final entries = _live.where((t) => t['accountId'] == a['id']).toList();
    final bal = logic.balance(
      _b(a['openingMinor']),
      entries.map(_entry).toList(),
    );
    return {
      ...a,
      'balanceMinor': '$bal',
      'pendingMinor': '0',
      'reportingBalanceMinor': '$bal',
      'entries': entries.length,
    };
  }

  Json _txn(
    String type,
    String role,
    String accountId,
    BigInt amount, {
    String status = 'cleared',
    String? groupId,
    Json body = const {},
    BigInt? personal,
  }) {
    final t = <String, Object?>{
      'id': _id('txn'),
      'createdAt': stamp,
      'updatedAt': stamp,
      'type': type,
      'role': role,
      'groupId': groupId,
      'date': body['date'] ?? today,
      'accountId': accountId,
      'amountMinor': '$amount',
      'currency': 'INR',
      'reportingCurrency': 'INR',
      'rate': '1',
      'reportingMinor': '$amount',
      'personalMinor': personal?.toString(),
      'categoryId': role == 'main' ? body['categoryId'] : null,
      'payee': role == 'main' ? body['payee'] : null,
      'note': role == 'main' ? body['note'] : null,
      'status': status,
      'debtId': body['debtId'],
      'tags': body['tags'] ?? <String>[],
      'lines': <Json>[],
      'deletedAt': null,
    };
    txns.add(t);
    return t;
  }

  Json _debt(String direction, String who, BigInt principal, String? txnId) {
    final d = <String, Object?>{
      'id': _id('debt'),
      'createdAt': stamp,
      'updatedAt': stamp,
      'direction': direction,
      'counterparty': who,
      'currency': 'INR',
      'principalMinor': '$principal',
      'startDate': today,
      'status': 'open',
      'method': 'reducing',
      'ratePct': '12',
      'termMonths': 3,
      'principalLeftMinor': '$principal',
      'interestDueMinor': '0',
      'totalDueMinor': '$principal',
      'interestPaidMinor': '0',
      'paidMinor': '0',
      'sourceTxnId': txnId,
      'payments': <Json>[],
      'emiMinor': null,
    };
    debts.add(d);
    return d;
  }

  (int, Object?) _create(Json body) {
    final type = body['type']! as String;
    final account = accounts.where((a) => a['id'] == body['accountId']);
    if (account.isEmpty) {
      return (400, {'message': 'Choose an account'});
    }
    final amount = _b(body['amountMinor']);
    final group = _id('grp');
    final inflow = const {'income', 'refund', 'borrowed'}.contains(type);
    switch (type) {
      case 'transfer' || 'international':
        final out = _txn(
          type,
          'out',
          body['accountId']! as String,
          -amount,
          groupId: group,
          body: body,
        );
        if (body['toAccountId'] case final String to) {
          _txn(
            type,
            'in',
            to,
            _b(body['toAmountMinor'] ?? body['amountMinor']),
            groupId: group,
            body: body,
            status: type == 'international' && body['received'] != true
                ? 'in_transit'
                : 'cleared',
          );
        } else {
          out['role'] = 'main';
        }
        if (body['feeMinor'] case final String fee) {
          _txn(
            type,
            'fee',
            body['accountId']! as String,
            -_b(fee),
            groupId: group,
            body: body,
          );
        }
        return (201, {...out, 'related': <Json>[]});
      case 'split':
        final people = (body['participants'] as List? ?? const []).cast<Json>();
        final others = people.fold(
          BigInt.zero,
          (a, p) => a + _b(p['amountMinor']),
        );
        final t = _txn(
          type,
          'main',
          body['accountId']! as String,
          -amount,
          groupId: group,
          body: body,
          personal: -(amount - others),
        );
        for (final p in people) {
          _debt(
            'lent',
            p['name']! as String,
            _b(p['amountMinor']),
            t['id'] as String?,
          );
        }
        return (201, {...t, 'related': <Json>[]});
      case 'lent' || 'borrowed':
        final t = _txn(
          type,
          'main',
          body['accountId']! as String,
          type == 'lent' ? -amount : amount,
          body: body,
        );
        _debt(
          type,
          body['counterparty']! as String,
          amount,
          t['id'] as String?,
        );
        return (201, {...t, 'related': <Json>[]});
      case 'repayment':
        final d = debts.where((d) => d['id'] == body['debtId']).firstOrNull;
        if (d == null) return (400, {'message': 'Choose the debt'});
        final lent = d['direction'] == 'lent';
        final t = _txn(
          type,
          'main',
          body['accountId']! as String,
          lent ? amount : -amount,
          body: body,
        );
        final left = _b(d['principalLeftMinor']) - amount;
        d['principalLeftMinor'] = '${left < BigInt.zero ? BigInt.zero : left}';
        d['totalDueMinor'] = d['principalLeftMinor'];
        if (left <= BigInt.zero) d['status'] = 'settled';
        return (201, {...t, 'related': <Json>[]});
      default:
        final t = _txn(
          type,
          'main',
          body['accountId']! as String,
          inflow ? amount : -amount,
          body: body,
        );
        return (201, {...t, 'related': <Json>[]});
    }
  }

  Json overview() {
    final month = _live
        .where((t) => (t['date']! as String).startsWith(today.substring(0, 7)))
        .map(_entry)
        .toList();
    final totals = logic.totals(month);
    final cash = accounts.fold(
      BigInt.zero,
      (a, acc) => a + _b(_account(acc)['balanceMinor']),
    );
    final transit = logic.inTransit(_live.map(_entry).toList());
    return {
      'currency': 'INR',
      'month': {
        'start': '${today.substring(0, 7)}-01',
        'income': '${totals.income}',
        'expense': '${totals.expense}',
        'net': '${totals.net}',
      },
      'cashMinor': '$cash',
      'inTransitMinor': '$transit',
      'cardsMinor': '0',
      'safeToSpend': {
        'safeMinor': '$cash',
        'dailyMinor': '${cash ~/ BigInt.from(20)}',
        'until': '2026-12-31',
      },
      'billsDue': occurrences.where((o) => o['status'] == 'unpaid').toList(),
      'budgets': <Json>[],
      'recent': _live.reversed.take(8).toList(),
      'accounts': accounts.length,
      'privacyMode': profile['privacyMode'],
      'missingRates': <String>[],
    };
  }

  Json wealth() {
    final items = [
      for (final a in accounts)
        logic.WorthItem(
          'account',
          a['id']! as String,
          _b(_account(a)['balanceMinor']),
          accountType: a['type'] as String?,
        ),
      for (final a in assets)
        logic.WorthItem(
          'asset',
          a['id']! as String,
          _b(a['valueMinor']),
          liquid: a['liquid'] == true,
        ),
      for (final d in debts.where((d) => d['status'] == 'open'))
        logic.WorthItem(
          d['direction'] == 'lent' ? 'receivable' : 'debt',
          d['id']! as String,
          _b(d['totalDueMinor']),
        ),
    ];
    final w = logic.netWorth(items);
    return {
      'currency': 'INR',
      'date': today,
      'totalMinor': '${w.total}',
      'liquidMinor': '${w.liquid}',
      'assetsMinor': '${w.assets}',
      'liabilitiesMinor': '${w.liabilities}',
      'byType': <Json>[],
      'byCurrency': <Json>[],
      'owed': <Json>[],
      'history': <Json>[],
      'goals': <Json>[],
      'missingRates': <String>[],
      'privacyMode': profile['privacyMode'],
    };
  }

  (int, Object?)? handle(http.Request request, Json body) {
    final seg = request.url.pathSegments.skip(2).toList();
    final q = request.url.queryParameters;
    if (seg.isEmpty || (seg.first != 'cashflow' && seg.first != 'wealth')) {
      return null;
    }
    switch ((request.method, seg)) {
      case ('GET', ['cashflow', 'overview']):
        return (200, overview());
      case ('GET', ['cashflow', 'profile']):
        return (200, profile);
      case ('PATCH', ['cashflow', 'profile']):
        profile.addAll(body);
        return (200, profile);
      case ('GET', ['cashflow', 'accounts']):
        return (
          200,
          {'items': accounts.map(_account).toList(), 'currency': 'INR'},
        );
      case ('POST', ['cashflow', 'accounts']):
        final a = addAccount(
          body['name']! as String,
          opening: body['openingMinor'] as String? ?? '0',
          type: body['type'] as String? ?? 'bank',
        );
        if (body['id'] case final String id) a['id'] = id;
        return (201, _account(a));
      case ('GET', ['cashflow', 'categories']):
        return (200, {'items': categories});
      case ('GET', ['cashflow', 'transactions']):
        var items = _live.reversed.where(
          (t) =>
              (q['type'] == null || t['type'] == q['type']) &&
              (q['q'] == null ||
                  '${t['payee'] ?? ''} ${t['note'] ?? ''}'
                      .toLowerCase()
                      .contains(q['q']!.toLowerCase())),
        );
        if (q['type'] == null && q['q'] == null) items = items.toList();
        final list = items.toList();
        final t = logic.totals(list.map(_entry).toList());
        return (
          200,
          {
            'items': list,
            'nextCursor': null,
            'currency': 'INR',
            'totals': {
              'income': '${t.income}',
              'expense': '${t.expense}',
              'net': '${t.net}',
            },
          },
        );
      case ('POST', ['cashflow', 'transactions']):
        if (body['id'] case final String id
            when txns.any((t) => t['id'] == id)) {
          return (
            409,
            {
              'error': {'code': 'duplicate', 'message': 'Already exists'},
            },
          );
        }
        return _create(body);
      case ('DELETE', ['cashflow', 'transactions', final id]):
        final t = txns.where((t) => t['id'] == id).firstOrNull;
        if (t == null) return (404, {'message': 'not found'});
        for (final x in txns) {
          if (x['id'] == id ||
              (t['groupId'] != null && x['groupId'] == t['groupId'])) {
            x['deletedAt'] = stamp;
          }
        }
        return (204, null);
      case ('POST', ['cashflow', 'transactions', final id, 'receive']):
        final t = txns.where((t) => t['id'] == id).firstOrNull;
        if (t == null) return (404, {'message': 'not found'});
        for (final x in txns) {
          if (x['groupId'] == t['groupId'] && x['role'] == 'in') {
            x['status'] = 'cleared';
          }
        }
        return (200, t);
      case ('GET', ['cashflow', 'budgets']):
        return (200, {'items': <Json>[]});
      case ('POST', ['cashflow', 'afford']):
        final safe = _b((overview()['safeToSpend']! as Json)['safeMinor']);
        final ok = _b(body['amountMinor']) <= safe;
        return (
          200,
          {
            'affordable': ok,
            'safeMinor': '$safe',
            'afterMinor': '${safe - _b(body['amountMinor'])}',
            'reason': ok
                ? 'Yes: it leaves money for the bills due before pay day.'
                : 'Not without touching money set aside for bills.',
          },
        );
      case ('GET', ['cashflow', 'bills']):
        return (
          200,
          {
            'items': bills,
            'timeline': occurrences,
            'monthlyTotalMinor': bills
                .fold(BigInt.zero, (a, b) => a + _b(b['amountMinor']))
                .toString(),
            'currency': 'INR',
          },
        );
      case ('POST', ['cashflow', 'occurrences', final id, 'pay']):
        final o = occurrences.where((o) => o['id'] == id).firstOrNull;
        if (o == null) return (404, {'message': 'not found'});
        o['status'] = 'paid';
        o['paidMinor'] = o['expectedMinor'];
        _txn(
          'bill',
          'main',
          accounts.first['id']! as String,
          -_b(o['expectedMinor']),
          body: {'payee': o['name']},
        );
        return (200, o);
      case ('POST', ['cashflow', 'occurrences', final id, 'skip']):
        final o = occurrences.where((o) => o['id'] == id).firstOrNull;
        if (o == null) return (404, {'message': 'not found'});
        o['status'] = 'skipped';
        return (200, o);
      case ('GET', ['cashflow', 'debts']):
        BigInt sum(String dir) => debts
            .where((d) => d['direction'] == dir && d['status'] == 'open')
            .fold(BigInt.zero, (a, d) => a + _b(d['totalDueMinor']));
        return (
          200,
          {
            'items': debts,
            'currency': 'INR',
            'owedToYouMinor': '${sum('lent')}',
            'youOweMinor': '${sum('borrowed')}',
          },
        );
      case ('GET', ['cashflow', 'debts', final id, 'schedule']):
        final d = debts.where((d) => d['id'] == id).firstOrNull;
        if (d == null) return (404, {'message': 'not found'});
        final terms = logic.DebtTerms(
          principal: _b(d['principalLeftMinor']),
          startDate: today,
          method: 'reducing',
          ratePct: '12',
        );
        final rows = q['payment'] != null
            ? logic.schedule(terms, payment: _b(q['payment']))
            : logic.schedule(terms, months: 3);
        return (
          200,
          {
            'rows': [
              for (final r in rows)
                {
                  'n': r.n,
                  'date': r.date,
                  'paymentMinor': '${r.payment}',
                  'interestMinor': '${r.interest}',
                  'principalMinor': '${r.principal}',
                  'balanceMinor': '${r.balance}',
                },
            ],
            'totalInterestMinor':
                '${rows.fold(BigInt.zero, (a, r) => a + r.interest)}',
            'payoffDate': rows.isEmpty ? null : rows.last.date,
            'paymentMinor': rows.isEmpty ? null : '${rows.first.payment}',
          },
        );
      case ('POST', ['cashflow', 'debts', final id, 'reminder']):
        final d = debts.where((d) => d['id'] == id).firstOrNull;
        return (200, {'text': 'Hi ${d?['counterparty']}, a gentle reminder.'});
      case ('GET', ['cashflow', 'insights']):
        final t = logic.totals(_live.map(_entry).toList());
        final cats = logic.byCategory(_live.map(_entry).toList());
        return (
          200,
          {
            'currency': 'INR',
            'from': q['from'],
            'to': q['to'],
            'totals': {
              'income': '${t.income}',
              'expense': '${t.expense}',
              'net': '${t.net}',
            },
            'byCategory': [
              for (final e in cats.entries)
                {
                  'key': e.key,
                  'label':
                      categories
                          .where((c) => c['id'] == e.key)
                          .firstOrNull?['name'] ??
                      'Uncategorised',
                  'amountMinor': '${e.value}',
                  'count': 1,
                },
            ],
            'byMonth': [
              {
                'month': today.substring(0, 7),
                'income': '${t.income}',
                'expense': '${t.expense}',
              },
            ],
          },
        );
      case ('GET', ['wealth', 'overview']):
        return (200, wealth());
      case ('GET', ['wealth', 'assets']):
        return (200, {'items': assets});
      case ('POST', ['wealth', 'assets']):
        final a = <String, Object?>{
          'id': body['id'] ?? _id('asset'),
          'createdAt': stamp,
          'updatedAt': stamp,
          'name': body['name'],
          'type': body['type'],
          'currency': body['currency'],
          'liquid': body['liquid'] ?? false,
          'accountId': null,
          'note': null,
          'archived': false,
          'valueMinor': body['valueMinor'],
          'valueDate': body['valueDate'],
          'valuations': [
            if (body['valueMinor'] != null)
              {
                'id': _id('val'),
                'date': body['valueDate'],
                'valueMinor': body['valueMinor'],
              },
          ],
        };
        assets.add(a);
        return (201, a);
      case ('POST', ['wealth', 'snapshots']):
        snapshots++;
        return (201, {'month': '2026-12-01'});
    }
    return null;
  }
}
