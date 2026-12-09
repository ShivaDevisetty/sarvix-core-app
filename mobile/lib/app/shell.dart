import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../modules/auth/auth_controller.dart';
import '../modules/calendar/calendar_screen.dart';
import '../modules/files/files_screen.dart';
import '../modules/fitness/fitness_screen.dart';
import '../modules/journey/journey_screen.dart';
import '../modules/travel/share_intake.dart';
import '../modules/travel/travel_screen.dart';
import '../modules/ids/ids_screen.dart';
import '../modules/home/home_screen.dart';
import '../modules/notes/notes_screen.dart';
import '../modules/notifications/notifications_screen.dart';
import '../modules/search/search_screen.dart';
import '../modules/todo/todo_screen.dart';
import '../modules/vault/vault_screen.dart';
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
      const NotesScreen(),
      const _ComingSoon(
        title: 'Cashflow',
        phase: 'Phase 4',
        text: 'Track income, spending, budgets and bills.',
      ),
      // Built only while shown, so screenshot blocking stays off elsewhere.
      if (_tab == 3) const VaultScreen() else const SizedBox.shrink(),
      const MenuScreen(),
    ];
    return Scaffold(
      body: SafeArea(
        child: ShareIntake(
          child: IndexedStack(index: _tab, children: pages),
        ),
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

  static const _modules = [('Wealth', 'Phase 4')];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(SarvixSpacing.xl),
      children: [
        Text('Menu', style: theme.textTheme.headlineSmall),
        const SizedBox(height: SarvixSpacing.lg),
        Card(
          child: Column(
            children: [
              for (final (key, icon, title, page) in [
                ('menu-todo', Icons.checklist, 'To-Do', const TodoScreen()),
                (
                  'menu-calendar',
                  Icons.event_outlined,
                  'Calendar',
                  const CalendarScreen(),
                ),
                (
                  'menu-notifications',
                  Icons.notifications_outlined,
                  'Notifications',
                  const NotificationsScreen(),
                ),
                (
                  'menu-files',
                  Icons.folder_outlined,
                  'My Files',
                  const FilesScreen(),
                ),
                ('menu-ids', Icons.badge_outlined, 'My IDs', const IdsScreen()),
                (
                  'menu-fitness',
                  Icons.fitness_center,
                  'Fitness',
                  const FitnessScreen(),
                ),
                (
                  'menu-travel',
                  Icons.flight_takeoff,
                  'Travel',
                  const TravelScreen(),
                ),
                (
                  'menu-journey',
                  Icons.auto_stories_outlined,
                  'My Journey',
                  const JourneyScreen(),
                ),
                ('menu-search', Icons.search, 'Search', const SearchScreen()),
              ])
                ListTile(
                  key: Key(key),
                  leading: Icon(icon),
                  title: Text(title),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => openPage(context, ref, page),
                ),
            ],
          ),
        ),
        const SizedBox(height: SarvixSpacing.lg),
        Text('Coming later', style: theme.textTheme.titleSmall),
        const SizedBox(height: SarvixSpacing.sm),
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
