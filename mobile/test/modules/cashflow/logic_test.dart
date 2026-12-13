import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sarvix_core/modules/cashflow/logic.dart';

// The same vectors web/src/modules/cashflow/logic.test.ts checks.
typedef J = Map<String, Object?>;

final J v = jsonDecode(
  File('../contract/test-vectors/cashflow.json').readAsStringSync(),
) as J;

List<J> _list(Object? raw) => (raw! as List<Object?>).cast<J>();
BigInt _b(Object? s) => BigInt.parse(s! as String);
BigInt? _bn(Object? s) => s == null ? null : BigInt.parse(s as String);

Entry _entry(J e) => Entry(
  type: e['type']! as String,
  role: e['role']! as String,
  amount: _b(e['amount']),
  reporting: _b(e['reporting']),
  personal: _bn(e['personal']),
  status: e['status']! as String,
  categoryId: e['categoryId'] as String?,
  lines: [
    for (final l in _list(e['lines'] ?? const <Object?>[]))
      Line(
        kind: l['kind']! as String,
        amount: _b(l['amount']),
        categoryId: l['categoryId'] as String?,
      ),
  ],
);

DebtTerms _terms(J t) => DebtTerms(
  principal: _b(t['principal']),
  startDate: t['startDate']! as String,
  method: t['method']! as String,
  ratePct: t['ratePct'] as String?,
  compounding: t['compounding'] as String?,
  fixedInterest: _bn(t['fixedInterest']),
);

void main() {
  final entries = _list(v['entries']).map(_entry).toList();

  test('counts each entry once, in the right place', () {
    expect([
      for (final e in entries)
        {'income': '${counts(e).income}', 'expense': '${counts(e).expense}'},
    ], v['counts']);
    final t = totals(entries);
    expect({
      'income': '${t.income}',
      'expense': '${t.expense}',
      'net': '${t.net}',
    }, v['totals']);
    expect(
      byCategory(entries).map((k, x) => MapEntry(k, '$x')),
      v['byCategory'],
    );
  });

  test('balances leave money in transit out', () {
    final b = v['balance']! as J;
    expect('${balance(_b(b['opening']), entries)}', b['result']);
    expect('${inTransit(entries)}', b['inTransit']);
  });

  test('debts replay with every interest method', () {
    for (final d in _list(v['debts'])) {
      final payments = [
        for (final p in _list(d['payments']))
          (date: p['date']! as String, amount: _b(p['amount'])),
      ];
      expect(
        debtState(
          _terms(d['terms']! as J),
          payments,
          d['asOf']! as String,
        ).toJson(),
        d['result'],
        reason: '${d['terms']}',
      );
    }
  });

  test('EMI', () {
    for (final c in _list(v['emi'])) {
      expect(
        '${emi(_b(c['principal']), c['ratePct']! as String, c['months']! as int)}',
        c['result'],
      );
    }
  });

  test('amortization table clears the balance', () {
    final s = v['schedule']! as J;
    final rows = schedule(_terms(s['terms']! as J), months: s['months'] as int);
    expect([for (final r in rows) r.toJson()], s['rows']);
    expect(rows.last.balance, BigInt.zero);
  });

  test('snowball and avalanche payoff', () {
    final p = v['payoff']! as J;
    final debts = [
      for (final d in _list(p['debts']))
        PlanDebt(
          d['id']! as String,
          _b(d['balance']),
          d['ratePct']! as String,
          _b(d['minimum']),
        ),
    ];
    for (final c in _list(p['cases'])) {
      final r = payoffPlan(debts, _b(c['budget']), c['strategy']! as String);
      expect({
        'order': r.order,
        'months': r.months,
        'totalInterest': r.totalInterest?.toString(),
        'paidOff': [
          for (final x in r.paidOff) {'id': x.id, 'month': x.month},
        ],
      }, c['result']);
    }
  });

  test('net worth never counts a linked asset twice', () {
    final n = v['netWorth']! as J;
    final items = [
      for (final i in _list(n['items']))
        WorthItem(
          i['kind']! as String,
          i['id']! as String,
          _b(i['value']),
          accountType: i['accountType'] as String?,
          liquid: i['liquid'] as bool? ?? false,
          accountId: i['accountId'] as String?,
        ),
    ];
    final r = netWorth(items);
    expect({
      'assets': '${r.assets}',
      'liabilities': '${r.liabilities}',
      'total': '${r.total}',
      'liquid': '${r.liquid}',
    }, n['result']);
  });

  test('safe to spend', () {
    for (final c in _list(v['safeToSpend'])) {
      final r = safeToSpend(
        available: _b(c['available']),
        billsDue: _b(c['billsDue']),
        fundsDue: _b(c['fundsDue']),
        days: c['days']! as int,
      );
      expect({'safe': '${r.safe}', 'daily': '${r.daily}'}, c['result']);
    }
  });

  test('budget lines', () {
    for (final c in _list(v['lineStatus'])) {
      final a = (c['args']! as List<Object?>).map(_b).toList();
      final r = lineStatus(a[0], a[1], a[2], a[3], a[4]);
      expect({
        'planned': '${r.planned}',
        'spent': '${r.spent}',
        'remaining': '${r.remaining}',
        'pct': r.pct,
      }, c['result']);
    }
  });

  test('months clamp to the end of shorter months', () {
    for (final c in _list(v['addMonths'])) {
      expect(addMonths(c['date']! as String, c['months']! as int), c['result']);
    }
  });

  test('import keys', () {
    for (final c in _list(v['importKey'])) {
      expect(
        importKey(
          c['accountId']! as String,
          c['date']! as String,
          _b(c['amount']),
          c['description']! as String,
        ),
        c['result'],
      );
    }
  });
}
