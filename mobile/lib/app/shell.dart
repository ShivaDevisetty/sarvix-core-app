import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../modules/auth/auth_controller.dart';
import '../modules/home/home_screen.dart';
import '../modules/settings/preferences.dart';
import '../theme/tokens.g.dart';

/// Five-tab shell: Home, Notes, Cashflow, Vault, Menu.
class AppShell extends StatefulWidget {
  const AppShell({super.key});

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final pages = [
      HomeScreen(onOpenTab: (i) => setState(() => _tab = i)),
      const _ComingSoon(
        title: 'Notes',
        phase: 'Phase 2',
        text: 'Write and organise private notes, linked to your plans.',
      ),
      const _ComingSoon(
        title: 'Cashflow',
        phase: 'Phase 4',
        text: 'Track income, spending, budgets and bills.',
      ),
      const _ComingSoon(
        title: 'Vault',
        phase: 'Phase 5',
        text: 'Passwords and secrets, encrypted on your device.',
      ),
      const MenuScreen(),
    ];
    return Scaffold(
      body: SafeArea(
        child: IndexedStack(index: _tab, children: pages),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Home'),
          NavigationDestination(
            icon: Icon(Icons.description_outlined),
            label: 'Notes',
          ),
          NavigationDestination(
            icon: Icon(Icons.account_balance_wallet_outlined),
            label: 'Cashflow',
          ),
          NavigationDestination(icon: Icon(Icons.lock_outline), label: 'Vault'),
          NavigationDestination(
            icon: Icon(Icons.grid_view_outlined),
            label: 'Menu',
          ),
        ],
      ),
    );
  }
}

class _ComingSoon extends StatelessWidget {
  const _ComingSoon({
    required this.title,
    required this.phase,
    required this.text,
  });
  final String title;
  final String phase;
  final String text;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      children: [
        Text(title, style: theme.textTheme.headlineSmall),
        const SizedBox(height: SarvixSpacing.lg),
        Text(text),
        const SizedBox(height: SarvixSpacing.sm),
        Text(
          'Arrives in $phase of the roadmap.',
          style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
        ),
      ],
    );
  }
}

class MenuScreen extends ConsumerWidget {
  const MenuScreen({super.key});

  static const _modules = [
    ('To-Do', 'Phase 2'),
    ('Calendar', 'Phase 2'),
    ('My Files', 'Phase 3'),
    ('Wealth', 'Phase 4'),
    ('My IDs', 'Phase 5'),
    ('Fitness', 'Phase 6'),
    ('Travel', 'Phase 6'),
    ('My Journey', 'Phase 6'),
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      children: [
        Text('Menu', style: theme.textTheme.headlineSmall),
        const SizedBox(height: SarvixSpacing.lg),
        Wrap(
          spacing: SarvixSpacing.sm,
          runSpacing: SarvixSpacing.sm,
          children: [
            for (final (name, phase) in _modules)
              Chip(label: Text('$name · $phase')),
          ],
        ),
        const SizedBox(height: SarvixSpacing.xl),
        Card(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.settings_outlined),
                title: const Text('Settings'),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const SettingsScreen(),
                  ),
                ),
              ),
              ListTile(
                key: const Key('sign-out'),
                leading: Icon(Icons.logout, color: theme.colorScheme.error),
                title: Text(
                  'Sign out',
                  style: TextStyle(color: theme.colorScheme.error),
                ),
                onTap: () =>
                    ref.read(authControllerProvider.notifier).signOut(),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
