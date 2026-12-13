import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/modules/cashflow/txn_form.dart';

import '../life/life_test.dart' show lifeApp, openMenuItem, tapVisible;

Future<void> openCashflow(WidgetTester tester) async {
  await tester.tap(find.text('Cashflow').last);
  await tester.pumpAndSettle();
}

Future<void> chooseType(WidgetTester tester, String label) async {
  await tester.tap(find.byKey(const Key('txn-type')));
  await tester.pumpAndSettle();
  await tester.tap(find.text(label).last);
  await tester.pumpAndSettle();
}

Future<void> openAdd(WidgetTester tester) async {
  await tester.tap(find.byKey(const Key('cashflow-add')));
  await tester.pumpAndSettle();
}

Future<void> save(WidgetTester tester) async {
  final button = find.byKey(const Key('txn-save'));
  await tester.scrollUntilVisible(
    button,
    200,
    scrollable: find
        .descendant(
          of: find.byType(AddTransactionScreen),
          matching: find.byType(Scrollable),
        )
        .first,
  );
  await tapVisible(tester, button);
}

void main() {
  testWidgets('add an account, then an expense; the month shows it', (
    tester,
  ) async {
    final server = await lifeApp(tester);
    await openCashflow(tester);
    await tester.tap(find.byKey(const Key('cashflow-first-account')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('account-add')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('account-name')), 'HDFC');
    await tester.enterText(find.byKey(const Key('account-opening')), '10000');
    await tester.tap(find.byKey(const Key('account-save')));
    await tester.pumpAndSettle();
    expect(server.cashflow.accounts.single['openingMinor'], '1000000');
    expect(find.text('₹10,000.00'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();

    await openAdd(tester);
    await tester.enterText(find.byKey(const Key('txn-amount')), '499.50');
    await tester.enterText(find.byKey(const Key('txn-payee')), 'Grocer');
    await save(tester);
    final t = server.cashflow.txns.single;
    expect(t['amountMinor'], '-49950');
    expect(t['payee'], 'Grocer');
    // Spent this month, and the recent list.
    expect(find.text('₹499.50'), findsOneWidget);
    await tester.tap(find.byKey(const Key('cashflow-search')));
    await tester.pumpAndSettle();
    expect(find.text('Grocer'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('txn-search')), 'zzz');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    expect(find.text('Grocer'), findsNothing);
    expect(find.text('No transactions match.'), findsOneWidget);
  });

  testWidgets('a transfer between own accounts is not spending', (
    tester,
  ) async {
    late String savings;
    final server = await lifeApp(
      tester,
      seed: (s) {
        s.cashflow.addAccount('HDFC', opening: '500000');
        savings = s.cashflow.addAccount('Savings')['id']! as String;
      },
    );
    await openCashflow(tester);
    await openAdd(tester);
    await chooseType(tester, 'Account Transfer');
    await tester.enterText(find.byKey(const Key('txn-amount')), '1000');
    await tester.tap(find.byKey(const Key('txn-to-account')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Savings · INR').last);
    await tester.pumpAndSettle();
    await save(tester);
    final legs = server.cashflow.txns;
    expect(legs.map((t) => t['role']), ['out', 'in']);
    expect(legs.last['accountId'], savings);
    // Spent and income both stay at zero.
    expect(find.text('₹0.00'), findsNWidgets(2));
  });

  testWidgets('an international transfer stays in transit until received', (
    tester,
  ) async {
    final server = await lifeApp(
      tester,
      seed: (s) {
        s.cashflow.addAccount('HDFC', opening: '500000');
        s.cashflow.addAccount('Abroad');
      },
    );
    await openCashflow(tester);
    await openAdd(tester);
    await chooseType(tester, 'International Transfer');
    await tester.enterText(find.byKey(const Key('txn-amount')), '2000');
    await tester.tap(find.byKey(const Key('txn-to-account')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Abroad · INR').last);
    await tester.pumpAndSettle();
    await save(tester);
    expect(server.cashflow.txns.last['status'], 'in_transit');
    expect(find.text('In transit'), findsWidgets);

    await tester.tap(find.byKey(const Key('cashflow-search')));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('In transit').first);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('txn-receive')));
    await tester.pumpAndSettle();
    expect(server.cashflow.txns.last['status'], 'cleared');
  });

  testWidgets('a split records the others as money lent, with a schedule', (
    tester,
  ) async {
    final server = await lifeApp(
      tester,
      seed: (s) => s.cashflow.addAccount('HDFC', opening: '500000'),
    );
    await openCashflow(tester);
    await openAdd(tester);
    await chooseType(tester, 'Split / Group Expense');
    await tester.enterText(find.byKey(const Key('txn-amount')), '3000');
    await tester.enterText(find.byKey(const Key('split-name-0')), 'Ravi');
    await tapVisible(tester, find.text('Split equally'));
    expect(
      tester
          .widget<TextField>(find.byKey(const Key('split-amount-0')))
          .controller!
          .text,
      '1500.00',
    );
    await save(tester);
    final t = server.cashflow.txns.single;
    expect(t['personalMinor'], '-150000');
    expect(server.cashflow.debts.single['counterparty'], 'Ravi');
    // Only the own share counts as spending.
    expect(find.text('₹1,500.00'), findsOneWidget);

    await tapVisible(tester, find.byKey(const Key('cf-debts')));
    expect(find.text('Lent to Ravi'), findsOneWidget);
    await tester.tap(find.text('Lent to Ravi'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('debt-payoff')), findsOneWidget);
    expect(find.textContaining('Paid off'), findsOneWidget);
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async => null,
    );
    await tester.tap(find.byKey(const Key('debt-reminder')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Reminder copied'), findsOneWidget);
  });

  testWidgets('a favourite adds a Quick Expense in one tap', (tester) async {
    final server = await lifeApp(
      tester,
      seed: (s) => s.cashflow.addAccount('Cash', type: 'cash'),
    );
    await openCashflow(tester);
    await tester.tap(find.byKey(const Key('cashflow-quick')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Coffee'));
    await tester.pumpAndSettle();
    final t = server.cashflow.txns.single;
    expect(t['amountMinor'], '-15000');
    expect(t['categoryId'], 'cat-food');
  });

  testWidgets('marking a bill paid records the expense', (tester) async {
    final server = await lifeApp(
      tester,
      seed: (s) {
        s.cashflow.addAccount('HDFC', opening: '500000');
        s.cashflow.addBill('Electricity', '230000', '2026-12-12');
      },
    );
    await openCashflow(tester);
    await tapVisible(tester, find.byKey(const Key('cf-bills')));
    final occ = server.cashflow.occurrences.single['id'];
    await tester.tap(find.byKey(Key('occ-menu-$occ')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Mark paid'));
    await tester.pumpAndSettle();
    expect(server.cashflow.occurrences.single['status'], 'paid');
    expect(server.cashflow.txns.single['amountMinor'], '-230000');
    expect(find.text('Nothing due.'), findsOneWidget);
  });

  testWidgets('privacy mode hides amounts until tapped', (tester) async {
    await lifeApp(
      tester,
      seed: (s) {
        s.cashflow.addAccount('HDFC', opening: '1234500');
        s.cashflow.profile['privacyMode'] = true;
      },
    );
    await openCashflow(tester);
    expect(find.text('₹12,345.00'), findsNothing);
    expect(find.text('•••••'), findsWidgets);
    await tester.tap(find.text('•••••').at(3));
    await tester.pump();
    expect(find.text('₹12,345.00'), findsOneWidget);
  });

  testWidgets('Wealth adds an asset to net worth', (tester) async {
    final server = await lifeApp(
      tester,
      seed: (s) => s.cashflow.addAccount('HDFC', opening: '100000'),
    );
    await openMenuItem(tester, 'menu-wealth');
    expect(find.text('₹1,000.00'), findsWidgets);
    await tester.tap(find.byKey(const Key('asset-add')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('asset-name')), 'Gold coins');
    await tester.enterText(find.byKey(const Key('asset-value')), '50000');
    await tester.tap(find.byKey(const Key('asset-save')));
    await tester.pumpAndSettle();
    expect(server.cashflow.assets.single['valueMinor'], '5000000');
    expect(
      tester
          .widget<Text>(
            find.descendant(
              of: find.byKey(const Key('wealth-total')),
              matching: find.byType(Text),
            ),
          )
          .data,
      '₹51,000.00',
    );
    await tester.tap(find.byKey(const Key('wealth-snapshot')));
    await tester.pumpAndSettle();
    expect(server.cashflow.snapshots, 1);
  });
}
