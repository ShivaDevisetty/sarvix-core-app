// Cashflow rules, ported from web/src/modules/cashflow/logic.ts. Integer minor
// units in BigInt, no floating point. Both ports run
// contract/test-vectors/cashflow.json (docs/adr/0020).

import '../../money/money.dart' show parseRate;

final _zero = BigInt.zero;
final _two = BigInt.two;

/// The fields of an entry the counting rules need.
class Entry {
  const Entry({
    required this.type,
    required this.role,
    required this.amount,
    required this.reporting,
    this.personal,
    this.status = 'cleared',
    this.categoryId,
    this.lines = const [],
  });

  final String type;
  final String role; // main | out | in | fee
  final BigInt amount; // signed, account currency
  final BigInt reporting; // signed, reporting currency
  final BigInt? personal; // own share of a split, same sign
  final String status; // cleared | pending | in_transit
  final String? categoryId;
  final List<Line> lines;
}

class Line {
  const Line({required this.kind, required this.amount, this.categoryId});
  final String kind;
  final BigInt amount;
  final String? categoryId;
}

/// Divides with round-half-to-even; [den] must be positive.
BigInt divHalfEven(BigInt num, BigInt den) {
  final negative = num.isNegative;
  final abs = num.abs();
  var q = abs ~/ den;
  final r2 = (abs % den) * _two;
  if (r2 > den || (r2 == den && q.isOdd)) q += BigInt.one;
  return negative ? -q : q;
}

/// Scales a reporting amount by part/whole of the account amount (half-even).
BigInt share(BigInt reporting, BigInt part, BigInt whole) {
  if (whole == _zero) return _zero;
  final sign = whole.isNegative ? -BigInt.one : BigInt.one;
  return divHalfEven(reporting * part * sign, whole * sign);
}

/// How one entry counts in income and expense, in reporting currency.
/// Transfers and lending never count; a split counts the own share; a refund
/// reduces expense; a repayment counts only its interest and fee lines.
({BigInt income, BigInt expense}) counts(Entry e) {
  final zero = (income: _zero, expense: _zero);
  if (e.role == 'out' || e.role == 'in') return zero;
  if (e.type == 'lent' || e.type == 'borrowed') return zero;
  if (e.role == 'fee') return (income: _zero, expense: -e.reporting);
  if (e.type == 'refund') return (income: _zero, expense: -e.reporting);
  if (e.type == 'repayment') {
    var interest = _zero;
    var fee = _zero;
    for (final l in e.lines) {
      if (l.kind == 'interest') interest += l.amount;
      if (l.kind == 'fee') fee += l.amount;
    }
    final whole = e.amount.abs();
    final i = share(e.reporting, interest, whole);
    final f = share(e.reporting, fee, whole);
    return e.amount.isNegative
        ? (income: _zero, expense: -(i + f))
        : (income: i, expense: _zero);
  }
  if (e.type == 'split') {
    final own = e.personal ?? e.amount;
    return (income: _zero, expense: -share(e.reporting, own, e.amount));
  }
  if (!e.reporting.isNegative) return (income: e.reporting, expense: _zero);
  return (income: _zero, expense: -e.reporting);
}

/// Spending per category in reporting currency, using split lines when present.
Map<String, BigInt> byCategory(List<Entry> entries) {
  final out = <String, BigInt>{};
  void add(String? key, BigInt v) {
    if (v == _zero) return;
    final k = key ?? 'uncategorised';
    out[k] = (out[k] ?? _zero) + v;
  }

  for (final e in entries) {
    final expense = counts(e).expense;
    if (expense == _zero) continue;
    final splits = e.lines.where((l) => l.kind == 'split').toList();
    if (splits.isNotEmpty && e.type != 'repayment') {
      final whole = splits.fold(_zero, (a, l) => a + l.amount);
      var left = expense;
      for (var i = 0; i < splits.length; i++) {
        final l = splits[i];
        final v = i == splits.length - 1
            ? left
            : share(expense, l.amount, whole);
        left -= v;
        add(l.categoryId ?? e.categoryId, v);
      }
    } else {
      add(e.categoryId, expense);
    }
  }
  return out;
}

({BigInt income, BigInt expense, BigInt net}) totals(List<Entry> entries) {
  var income = _zero;
  var expense = _zero;
  for (final e in entries) {
    final c = counts(e);
    income += c.income;
    expense += c.expense;
  }
  return (income: income, expense: expense, net: income - expense);
}

/// Account balance: opening plus every entry that has reached the account.
BigInt balance(BigInt opening, List<Entry> entries) => entries.fold(
  opening,
  (sum, e) => e.status == 'in_transit' ? sum : sum + e.amount,
);

/// Money sent but not yet received (receiving legs still in transit).
BigInt inTransit(List<Entry> entries) => entries.fold(
  _zero,
  (sum, e) => e.status == 'in_transit' && e.role == 'in' ? sum + e.amount : sum,
);

// --- Dates (yyyy-mm-dd, calendar arithmetic only) -----------------------------

DateTime _day(String iso) => DateTime.utc(
  int.parse(iso.substring(0, 4)),
  int.parse(iso.substring(5, 7)),
  int.parse(iso.substring(8, 10)),
);
String _iso(DateTime d) => d.toIso8601String().substring(0, 10);

int daysBetween(String a, String b) => _day(b).difference(_day(a)).inDays;

/// Adds months, clamping to the last day of a shorter month.
String addMonths(String iso, int n) {
  final y = int.parse(iso.substring(0, 4));
  final m = int.parse(iso.substring(5, 7)) - 1 + n;
  final d = int.parse(iso.substring(8, 10));
  final year = y + (m / 12).floor();
  final month = ((m % 12) + 12) % 12;
  final last = DateTime.utc(year, month + 2, 0).day;
  return _iso(DateTime.utc(year, month + 1, d < last ? d : last));
}

// --- Debts ---------------------------------------------------------------------

class DebtTerms {
  const DebtTerms({
    required this.principal,
    required this.startDate,
    required this.method,
    this.ratePct,
    this.compounding,
    this.fixedInterest,
  });
  final BigInt principal;
  final String startDate;
  final String method; // none | simple | compound | reducing | fixed
  final String? ratePct;
  final String? compounding; // monthly | yearly
  final BigInt? fixedInterest;
}

({BigInt num, BigInt den})? _rateFraction(String? ratePct) {
  if (ratePct == null || ratePct.isEmpty || ratePct == '0') return null;
  final r = parseRate(ratePct);
  return (num: r.num, den: r.den * BigInt.from(100));
}

BigInt _monthly(BigInt base, ({BigInt num, BigInt den}) r) =>
    divHalfEven(base * r.num, r.den * BigInt.from(12));

class DebtState {
  DebtState(this.principal);
  BigInt principal;
  BigInt interestDue = BigInt.zero;
  BigInt interestPaid = BigInt.zero;
  BigInt principalPaid = BigInt.zero;
  List<({BigInt interest, BigInt principal})> splits = [];

  Map<String, Object?> toJson() => {
    'principal': '$principal',
    'interestDue': '$interestDue',
    'interestPaid': '$interestPaid',
    'principalPaid': '$principalPaid',
    'splits': [
      for (final s in splits)
        {'interest': '${s.interest}', 'principal': '${s.principal}'},
    ],
  };
}

/// Replays a debt to [asOf], applying payments in date order: unpaid interest
/// first, then principal. Unpaid interest earns interest only when compound.
DebtState debtState(
  DebtTerms terms,
  List<({String date, BigInt amount})> payments,
  String asOf,
) {
  final r = _rateFraction(terms.ratePct);
  final state = DebtState(terms.principal);
  if (terms.method == 'fixed') state.interestDue = terms.fixedInterest ?? _zero;
  var accruedTo = terms.startDate;
  var step = 1;
  void accrue(String to) {
    if (r == null || terms.method == 'none' || terms.method == 'fixed') {
      accruedTo = to;
      return;
    }
    if (terms.method == 'simple') {
      final days = BigInt.from(
        daysBetween(accruedTo, to) < 0 ? 0 : daysBetween(accruedTo, to),
      );
      state.interestDue += divHalfEven(
        state.principal * r.num * days,
        r.den * BigInt.from(365),
      );
      accruedTo = to;
      return;
    }
    final yearly = terms.method == 'compound' && terms.compounding == 'yearly';
    for (;;) {
      final boundary = addMonths(terms.startDate, yearly ? step * 12 : step);
      if (boundary.compareTo(to) > 0) break;
      if (terms.method == 'reducing') {
        state.interestDue += _monthly(state.principal, r);
      } else if (yearly) {
        state.interestDue += divHalfEven(
          (state.principal + state.interestDue) * r.num,
          r.den,
        );
      } else {
        state.interestDue += _monthly(state.principal + state.interestDue, r);
      }
      step += 1;
    }
    accruedTo = to;
  }

  final ordered =
      [for (var i = 0; i < payments.length; i++) (p: payments[i], i: i)]
        ..sort((a, b) {
          final c = a.p.date.compareTo(b.p.date);
          return c != 0 ? c : a.i - b.i;
        });
  final bySource = List<({BigInt interest, BigInt principal})?>.filled(
    payments.length,
    null,
  );
  for (final o in ordered) {
    accrue(o.p.date);
    final interest = o.p.amount < state.interestDue
        ? o.p.amount
        : state.interestDue;
    var principal = o.p.amount - interest;
    if (principal > state.principal) principal = state.principal;
    state.interestDue -= interest;
    state.interestPaid += interest;
    state.principal -= principal;
    state.principalPaid += principal;
    bySource[o.i] = (interest: interest, principal: principal);
  }
  state.splits = bySource
      .whereType<({BigInt interest, BigInt principal})>()
      .toList();
  if (asOf.compareTo(accruedTo) > 0) accrue(asOf);
  return state;
}

/// Equal monthly instalment for a reducing-balance loan (half-even).
BigInt emi(BigInt principal, String ratePct, int months) {
  if (months <= 0) throw RangeError('Term must be at least one month');
  final r = _rateFraction(ratePct);
  if (r == null) return divHalfEven(principal, BigInt.from(months));
  final n = r.num;
  final d = r.den * BigInt.from(12);
  final grow = (d + n).pow(months);
  final base = d.pow(months);
  return divHalfEven(principal * n * grow, d * (grow - base));
}

class ScheduleRow {
  const ScheduleRow(
    this.n,
    this.date,
    this.payment,
    this.interest,
    this.principal,
    this.balance,
  );
  final int n;
  final String date;
  final BigInt payment;
  final BigInt interest;
  final BigInt principal;
  final BigInt balance;

  Map<String, Object?> toJson() => {
    'n': n,
    'date': date,
    'payment': '$payment',
    'interest': '$interest',
    'principal': '$principal',
    'balance': '$balance',
  };
}

/// Month-by-month plan: an amortization table with a term, otherwise a
/// projection at [payment]. Stops at 600 months.
List<ScheduleRow> schedule(
  DebtTerms terms, {
  int? months,
  BigInt? payment,
  String? from,
  BigInt? balance,
}) {
  final r = _rateFraction(terms.ratePct);
  var left = balance ?? terms.principal;
  final start = from ?? terms.startDate;
  final pay =
      payment ??
      (months != null ? emi(left, terms.ratePct ?? '0', months) : null);
  if (pay == null || pay <= _zero) return [];
  final rows = <ScheduleRow>[];
  var unpaidFixed = terms.method == 'fixed'
      ? (terms.fixedInterest ?? _zero)
      : _zero;
  for (var n = 1; left > _zero && n <= 600; n++) {
    var interest = _zero;
    if (r != null &&
        const {'reducing', 'compound', 'simple'}.contains(terms.method)) {
      interest = _monthly(left, r);
    }
    if (unpaidFixed > _zero) {
      interest = unpaidFixed < pay ? unpaidFixed : pay;
      unpaidFixed -= interest;
    }
    var principal = pay - interest;
    if (principal <= _zero && interest > _zero && unpaidFixed == _zero) {
      return rows; // never pays off
    }
    if (principal > left || (months != null && n == months)) principal = left;
    left -= principal;
    rows.add(
      ScheduleRow(
        n,
        addMonths(start, n),
        interest + principal,
        interest,
        principal,
        left,
      ),
    );
  }
  return rows;
}

class PlanDebt {
  const PlanDebt(this.id, this.balance, this.ratePct, this.minimum);
  final String id;
  final BigInt balance;
  final String ratePct;
  final BigInt minimum;
}

/// Snowball (smallest balance first) or avalanche (highest rate first).
({
  List<String> order,
  int? months,
  BigInt? totalInterest,
  List<({String id, int month})> paidOff,
})
payoffPlan(List<PlanDebt> debts, BigInt budget, String strategy) {
  final order = [...debts]
    ..sort((a, b) {
      if (strategy == 'snowball') {
        final c = a.balance.compareTo(b.balance);
        return c != 0 ? c : a.id.compareTo(b.id);
      }
      final ra = _rateFraction(a.ratePct) ?? (num: _zero, den: BigInt.one);
      final rb = _rateFraction(b.ratePct) ?? (num: _zero, den: BigInt.one);
      final cmp = ra.num * rb.den - rb.num * ra.den;
      return cmp == _zero ? a.id.compareTo(b.id) : (cmp > _zero ? -1 : 1);
    });
  final left = {for (final d in order) d.id: d.balance};
  final paidOff = <({String id, int month})>[];
  var totalInterest = _zero;
  var month = 0;
  final minimums = order.fold(_zero, (a, d) => a + d.minimum);
  final ids = [for (final d in order) d.id];
  if (budget < minimums) {
    return (order: ids, months: null, totalInterest: null, paidOff: paidOff);
  }
  while (left.values.any((v) => v > _zero) && month < 600) {
    month += 1;
    for (final d in order) {
      final b = left[d.id]!;
      if (b <= _zero) continue;
      final r = _rateFraction(d.ratePct);
      final i = r == null ? _zero : _monthly(b, r);
      totalInterest += i;
      left[d.id] = b + i;
    }
    var spare = budget;
    for (final d in order) {
      final b = left[d.id]!;
      if (b <= _zero) continue;
      final p = d.minimum < b ? d.minimum : b;
      left[d.id] = b - p;
      spare -= p;
    }
    for (final d in order) {
      if (spare <= _zero) break;
      final b = left[d.id]!;
      if (b <= _zero) continue;
      final p = spare < b ? spare : b;
      left[d.id] = b - p;
      spare -= p;
    }
    for (final d in order) {
      if (left[d.id]! <= _zero && !paidOff.any((x) => x.id == d.id)) {
        paidOff.add((id: d.id, month: month));
      }
    }
  }
  final done = left.values.every((v) => v <= _zero);
  return (
    order: ids,
    months: done ? month : null,
    totalInterest: done ? totalInterest : null,
    paidOff: paidOff,
  );
}

// --- Budgets, safe to spend, net worth ----------------------------------------

/// planned = amount + carried in + moved in - moved out; pct is whole percent, floor.
({BigInt planned, BigInt spent, BigInt remaining, int pct}) lineStatus(
  BigInt amount,
  BigInt carriedIn,
  BigInt movedIn,
  BigInt movedOut,
  BigInt spent,
) {
  final planned = amount + carriedIn + movedIn - movedOut;
  final pct = planned > _zero
      ? (spent * BigInt.from(100) ~/ planned).toInt()
      : (spent > _zero ? 100 : 0);
  return (planned: planned, spent: spent, remaining: planned - spent, pct: pct);
}

/// What can be spent until the next pay day; the daily figure rounds down.
({BigInt safe, BigInt daily}) safeToSpend({
  required BigInt available,
  required BigInt billsDue,
  required BigInt fundsDue,
  required int days,
}) {
  final safe = available - billsDue - fundsDue;
  final d = BigInt.from(days < 1 ? 1 : days);
  return (safe: safe, daily: safe > _zero ? safe ~/ d : _zero);
}

class WorthItem {
  const WorthItem(
    this.kind,
    this.id,
    this.value, {
    this.accountType,
    this.liquid = false,
    this.accountId,
  });
  final String
  kind; // account | asset | receivable | in_transit | debt | liability
  final String id;
  final BigInt value;
  final String? accountType;
  final bool liquid;
  final String? accountId;
}

const _liquidAccounts = {'bank', 'cash', 'savings', 'wallet'};

/// Net worth in one currency; an asset linked to an account counts once.
({BigInt assets, BigInt liabilities, BigInt total, BigInt liquid}) netWorth(
  List<WorthItem> items,
) {
  final linked = {
    for (final i in items)
      if (i.kind == 'account') i.id,
  };
  var assets = _zero;
  var liabilities = _zero;
  var liquid = _zero;
  for (final i in items) {
    switch (i.kind) {
      case 'account':
        if (!i.value.isNegative) {
          assets += i.value;
          if (_liquidAccounts.contains(i.accountType)) liquid += i.value;
        } else {
          liabilities += -i.value;
          liquid += i.value;
        }
      case 'asset':
        if (i.accountId != null && linked.contains(i.accountId)) break;
        assets += i.value;
        if (i.liquid) liquid += i.value;
      case 'receivable' || 'in_transit':
        assets += i.value;
      case 'debt' || 'liability':
        liabilities += i.value;
        liquid -= i.value;
    }
  }
  return (
    assets: assets,
    liabilities: liabilities,
    total: assets - liabilities,
    liquid: liquid,
  );
}

/// Dedupe key for imported statement lines.
String importKey(
  String accountId,
  String date,
  BigInt amount,
  String description,
) {
  final text = description
      .toLowerCase()
      .replaceAll(RegExp('[^a-z0-9]+'), ' ')
      .trim();
  return '$accountId|$date|$amount|$text';
}
