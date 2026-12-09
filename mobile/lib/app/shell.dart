import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../api/productivity.dart';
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
import '../modules/productivity/format.dart';
import '../modules/membership/membership_screen.dart';
import '../modules/settings/preferences.dart';
import '../offline/offline_ui.dart';
import '../theme/tokens.g.dart';
import 'entry_points.dart';

/// Five-tab shell: Home, Notes, Cashflow, Vault, Menu.
class AppShell extends ConsumerStatefulWidget {
  const AppShell({super.key});

  @override
  ConsumerState<AppShell> createState() => _AppShellState();
}

class _AppShellState extends ConsumerState<AppShell> {
  int _tab = 0;
  StreamSubscription<Uri>? _links;

  @override
  void initState() {
    super.initState();
    final source = ref.read(entrySourceProvider);
    _links = source.links.listen(_open);
    source.initial().then((uri) {
      if (uri != null) _open(uri);
    });
  }

  @override
  void dispose() {
    _links?.cancel();
    super.dispose();
  }

  /// Opens what a link, shortcut, widget, tile or App Intent asked for.
  Future<void> _open(Uri uri) async {
    final action = parseEntry(uri);
    if (action == null || !mounted) return;
    Navigator.of(context).popUntil((r) => r.isFirst);
    switch (action) {
      case EntryAction.today:
        setState(() => _tab = 0);
      case EntryAction.vault:
        setState(() => _tab = 3); // the Vault always asks to unlock
      case EntryAction.calendar:
        await openPage(context, ref, const CalendarScreen());
      case EntryAction.search:
        await openPage(context, ref, const SearchScreen());
      case EntryAction.addTask:
      case EntryAction.newNote:
        await showDialog<void>(
          context: context,
          builder: (_) => QuickEntryDialog(note: action == EntryAction.newNote),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    // Keeps the home-screen widgets in step with Home.
    ref.listen<AsyncValue<HomeData>>(homeProvider, (_, next) {
      final home = next.value;
      if (home != null) {
        publishWidgets(home, showTitles: ref.read(widgetTitlesProvider));
      }
    });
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
        child: OfflineSync(
          child: ShareIntake(
            child: IndexedStack(index: _tab, children: pages),
          ),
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
                key: const Key('menu-membership'),
                leading: const Icon(Icons.workspace_premium_outlined),
                title: const Text('Membership'),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const MembershipScreen(),
                  ),
                ),
              ),
              ListTile(
                key: const Key('menu-sync'),
                leading: const Icon(Icons.sync),
                title: const Text('Sync and offline'),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const SyncScreen()),
                ),
              ),
              SwitchListTile(
                key: const Key('menu-widget-titles'),
                secondary: const Icon(Icons.widgets_outlined),
                title: const Text('Show titles in widgets'),
                subtitle: const Text(
                  'Off: widgets show counts only, like "3 tasks today".',
                ),
                value: ref.watch(widgetTitlesProvider),
                onChanged: (on) =>
                    ref.read(widgetTitlesProvider.notifier).set(on),
              ),
              ListTile(
                key: const Key('sign-out'),
                leading: Icon(Icons.logout, color: theme.colorScheme.error),
                title: Text(
                  'Sign out',
                  style: TextStyle(color: theme.colorScheme.error),
                ),
                onTap: () => _signOut(context, ref),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Signing out removes everything kept for offline use, so changes that have
/// not synced yet would be lost: ask first.
Future<void> _signOut(BuildContext context, WidgetRef ref) async {
  final engine = ref.read(sarvixApiProvider).offline;
  final waiting = engine == null ? 0 : (await engine.pending()).length;
  if (waiting > 0 && context.mounted) {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sign out with unsynced changes?'),
        content: Text(
          '$waiting change${waiting == 1 ? ' has' : 's have'} not reached Sarvix yet '
          'and will be lost. Connect to the internet and sync first to keep '
          '${waiting == 1 ? 'it' : 'them'}.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('sign-out-anyway'),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Sign out anyway'),
          ),
        ],
      ),
    );
    if (ok != true) return;
  }
  // Not awaited: the widget is cleared alongside, and a platform without
  // widgets must never hold up signing out.
  unawaited(clearWidgets());
  await ref.read(authControllerProvider.notifier).signOut();
}

/// Whether widgets may show event and task titles (off: counts only).
class WidgetTitles extends Notifier<bool> {
  @override
  bool build() {
    final store = ref.watch(offlineEngineProvider)?.store;
    store?.read('w:titles').then((v) {
      if (v == 'true') state = true;
    });
    return false;
  }

  Future<void> set(bool on) async {
    state = on;
    await ref.read(offlineEngineProvider)?.store.write('w:titles', '$on');
    final home = ref.read(homeProvider).value;
    if (home != null) await publishWidgets(home, showTitles: on);
  }
}

final widgetTitlesProvider = NotifierProvider<WidgetTitles, bool>(
  WidgetTitles.new,
);

/// Add a task (to My Day) or a note quickly, from a shortcut, widget,
/// Quick Settings tile or App Intent. Works offline like everywhere else.
class QuickEntryDialog extends ConsumerStatefulWidget {
  const QuickEntryDialog({super.key, required this.note});
  final bool note;

  @override
  ConsumerState<QuickEntryDialog> createState() => _QuickEntryDialogState();
}

class _QuickEntryDialogState extends ConsumerState<QuickEntryDialog> {
  final _title = TextEditingController();
  final _body = TextEditingController();
  bool _saving = false;

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final title = _title.text.trim();
    if (title.isEmpty && (!widget.note || _body.text.trim().isEmpty)) return;
    setState(() => _saving = true);
    final api = ref.read(productivityApiProvider);
    try {
      if (widget.note) {
        await api.createNote({'title': title, 'body': _body.text});
      } else {
        await api.createTask({'title': title, 'inMyDay': true});
      }
      ref.invalidate(homeProvider);
      if (mounted) Navigator.of(context).pop();
    } on Object catch (e) {
      if (mounted) {
        setState(() => _saving = false);
        showError(context, e);
      }
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.note ? 'New note' : 'Add to My Day'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        TextField(
          key: const Key('quick-entry-title'),
          controller: _title,
          autofocus: true,
          decoration: InputDecoration(
            labelText: widget.note ? 'Title' : 'Task',
          ),
          textInputAction: widget.note
              ? TextInputAction.next
              : TextInputAction.done,
          onSubmitted: widget.note ? null : (_) => _save(),
        ),
        if (widget.note)
          TextField(
            key: const Key('quick-entry-body'),
            controller: _body,
            minLines: 3,
            maxLines: 6,
            decoration: const InputDecoration(labelText: 'Note'),
          ),
      ],
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: const Text('Cancel'),
      ),
      FilledButton(
        key: const Key('quick-entry-save'),
        onPressed: _saving ? null : _save,
        child: const Text('Save'),
      ),
    ],
  );
}
