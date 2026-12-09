import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme/tokens.g.dart';
import '../auth/auth_controller.dart';

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key, required this.onOpenTab});

  /// Switches the shell to another tab (1 Notes, 2 Cashflow, 3 Vault, 4 Menu).
  final ValueChanged<int> onOpenTab;

  static String greeting(DateTime now) => now.hour < 12
      ? 'Good morning'
      : now.hour < 17
      ? 'Good afternoon'
      : 'Good evening';

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(authControllerProvider).value;
    final firstName = (me?.user.name ?? '').split(' ').first;
    final theme = Theme.of(context);
    final cards = [
      ('Notes', 'Coming in Phase 2', 1),
      ('Cashflow', 'Coming in Phase 4', 2),
      ('Vault', 'Coming in Phase 5', 3),
      ('Settings', 'Region, appearance and security', 4),
    ];
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      children: [
        Text(
          '${greeting(DateTime.now())}, $firstName',
          key: const Key('greeting'),
          style: theme.textTheme.headlineSmall,
        ),
        const SizedBox(height: SarvixSpacing.xl),
        for (final (title, subtitle, tab) in cards)
          Card(
            child: ListTile(
              title: Text(title),
              subtitle: Text(subtitle),
              onTap: () => onOpenTab(tab),
            ),
          ),
      ],
    );
  }
}
