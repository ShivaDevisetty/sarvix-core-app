import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/productivity.dart';
import '../../theme/tokens.g.dart';
import '../auth/auth_controller.dart';
import '../calendar/calendar_screen.dart';
import '../fitness/fitness_screen.dart';
import '../notifications/notifications_screen.dart';
import '../productivity/format.dart';
import '../search/search_screen.dart';
import '../todo/todo_screen.dart';

/// Opens a full-screen module page, then refreshes Home.
Future<void> openPage(BuildContext context, WidgetRef ref, Widget page) async {
  await Navigator.of(context)
      .push(MaterialPageRoute<void>(builder: (_) => page));
  ref.invalidate(homeProvider);
}

/// Home dashboard v1: today's events, My Day, due tasks, pinned notes and
/// unread reminders.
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
    final home = ref.watch(homeProvider);
    final twelve = ref.watch(twelveHourProvider);

    return RefreshIndicator(
      onRefresh: () => ref.refresh(homeProvider.future),
      child: ListView(
        padding: const EdgeInsets.all(SarvixSpacing.xl),
        children: [
          Text(
            '${greeting(DateTime.now())}, $firstName',
            key: const Key('greeting'),
            style: theme.textTheme.headlineSmall,
          ),
          const SizedBox(height: SarvixSpacing.lg),
          Wrap(
            spacing: SarvixSpacing.sm,
            runSpacing: SarvixSpacing.sm,
            children: [
              ActionChip(
                avatar: const Icon(Icons.description_outlined, size: 18),
                label: const Text('Notes'),
                onPressed: () => onOpenTab(1),
              ),
              ActionChip(
                key: const Key('open-todo'),
                avatar: const Icon(Icons.checklist, size: 18),
                label: const Text('To-Do'),
                onPressed: () => openPage(context, ref, const TodoScreen()),
              ),
              ActionChip(
                avatar: const Icon(Icons.event_outlined, size: 18),
                label: const Text('Calendar'),
                onPressed: () => openPage(context, ref, const CalendarScreen()),
              ),
              ActionChip(
                avatar: const Icon(Icons.search, size: 18),
                label: const Text('Search'),
                onPressed: () => openPage(context, ref, const SearchScreen()),
              ),
            ],
          ),
          const SizedBox(height: SarvixSpacing.lg),
          ...switch (home) {
            AsyncData(:final value) => _panels(context, ref, value, twelve),
            AsyncError() => [
              Text(
                'Could not load your day. Pull to retry.',
                style: TextStyle(color: theme.colorScheme.error),
              ),
            ],
            _ => [const Center(child: CircularProgressIndicator())],
          },
        ],
      ),
    );
  }

  List<Widget> _panels(
    BuildContext context,
    WidgetRef ref,
    HomeData home,
    bool twelve,
  ) {
    final muted = TextStyle(
      color: Theme.of(context).colorScheme.onSurfaceVariant,
    );
    return [
      if (home.notifications.isNotEmpty)
        _Panel(
          key: const Key('home-reminders'),
          title: 'Reminders (${home.unreadCount} unread)',
          icon: Icons.notifications_active_outlined,
          onOpen: () => openPage(context, ref, const NotificationsScreen()),
          children: [
            for (final n in home.notifications)
              Text(n.title, maxLines: 1, overflow: TextOverflow.ellipsis),
          ],
        ),
      _Panel(
        title: "Today's events",
        icon: Icons.event_outlined,
        onOpen: () => openPage(context, ref, const CalendarScreen()),
        children: home.events.isEmpty
            ? [Text('Nothing scheduled today.', style: muted)]
            : [
                for (final e in home.events)
                  Text(
                    '${e.allDay ? 'All day' : clockOf(e.startsAt, twelveHour: twelve)}  ${e.title}',
                  ),
              ],
      ),
      _Panel(
        key: const Key('home-myday'),
        title: 'My Day',
        icon: Icons.wb_sunny_outlined,
        onOpen: () => openPage(context, ref, const TodoScreen()),
        children: [
          if (home.myDay.isEmpty)
            Text('Pick a few tasks to focus on today.', style: muted),
          for (final t in home.myDay)
            Text(
              t.title,
              style: t.completed
                  ? const TextStyle(decoration: TextDecoration.lineThrough)
                  : null,
            ),
          _QuickAdd(),
        ],
      ),
      _Panel(
        title: 'Due today',
        icon: Icons.checklist,
        onOpen: () => openPage(context, ref, const TodoScreen()),
        children: [
          if (home.dueToday.isEmpty) Text('Nothing due today.', style: muted),
          for (final t in home.dueToday)
            Text(
              t.dueTime == null
                  ? t.title
                  : '${t.title} · ${clockText(t.dueTime!, twelveHour: twelve)}',
            ),
          if (home.overdueCount > 0)
            Text(
              '${home.overdueCount} overdue task${home.overdueCount == 1 ? '' : 's'}',
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
        ],
      ),
      if (home.fitness case final f?)
        _Panel(
          key: const Key('home-fitness'),
          title: 'Fitness today',
          icon: Icons.fitness_center,
          onOpen: () => openPage(context, ref, const FitnessScreen()),
          children: [
            Text(
              'Steps ${f.steps == null ? '—' : _int(f.steps!)} of ${_int(f.stepGoal)}',
            ),
            Text('Calories ${_int(f.kcal)} of ${_int(f.kcalTarget)}'),
            Text(
              f.workoutName == null
                  ? 'Rest day'
                  : '${f.workoutName} · ${f.workoutStatus!.replaceAll('_', ' ')}',
            ),
          ],
        ),
      _Panel(
        title: 'Pinned notes',
        icon: Icons.push_pin_outlined,
        onOpen: () => onOpenTab(1),
        children: home.pinnedNotes.isEmpty
            ? [Text('Pin a note to keep it here.', style: muted)]
            : [
                for (final n in home.pinnedNotes)
                  Text(
                    n.title.isEmpty ? 'Untitled' : n.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
              ],
      ),
    ];
  }
}

/// 12345 → "12,345".
String _int(num v) => v.round().toString().replaceAllMapped(
  RegExp(r'\B(?=(\d{3})+(?!\d))'),
  (_) => ',',
);

class _Panel extends StatelessWidget {
  const _Panel({
    super.key,
    required this.title,
    required this.icon,
    required this.onOpen,
    required this.children,
  });
  final String title;
  final IconData icon;
  final VoidCallback onOpen;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: InkWell(
        onTap: onOpen,
        borderRadius: BorderRadius.circular(SarvixRadius.lg),
        child: Padding(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(icon, size: 20, color: theme.colorScheme.primary),
                  const SizedBox(width: SarvixSpacing.sm),
                  Text(title, style: theme.textTheme.titleMedium),
                ],
              ),
              const SizedBox(height: SarvixSpacing.sm),
              for (final c in children)
                Padding(
                  padding: const EdgeInsets.only(top: SarvixSpacing.xs),
                  child: c,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Adds a task straight into My Day.
class _QuickAdd extends ConsumerStatefulWidget {
  @override
  ConsumerState<_QuickAdd> createState() => _QuickAddState();
}

class _QuickAddState extends ConsumerState<_QuickAdd> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final title = _controller.text.trim();
    if (title.isEmpty) return;
    _controller.clear();
    try {
      await ref.read(productivityApiProvider).createTask({
        'title': title,
        'inMyDay': true,
      });
      ref.invalidate(homeProvider);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) => TextField(
    key: const Key('home-quick-add'),
    controller: _controller,
    decoration: InputDecoration(
      hintText: 'Add to My Day',
      isDense: true,
      suffixIcon: IconButton(
        tooltip: 'Add',
        icon: const Icon(Icons.add),
        onPressed: _submit,
      ),
    ),
    onSubmitted: (_) => _submit(),
  );
}
