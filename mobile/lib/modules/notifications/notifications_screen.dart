import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/productivity.dart';
import '../../theme/tokens.g.dart';
import '../productivity/format.dart';

/// Notification center: reminders that fired, with read state and snooze.
///
/// Push to this device needs Firebase configuration, which is not set up yet;
/// until then reminders appear here and on the web.
class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  late Future<(List<AppNotification>, int)> _items = _load();

  Future<(List<AppNotification>, int)> _load() =>
      ref.read(productivityApiProvider).notifications();

  void _reload() {
    ref.invalidate(homeProvider);
    setState(() {
      _items = _load();
    });
  }

  Future<void> _run(Future<void> Function() action, [String? done]) async {
    try {
      await action();
      _reload();
      if (done != null && mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(done)));
      }
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.read(productivityApiProvider);
    final twelve = ref.watch(twelveHourProvider);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          TextButton(
            key: const Key('mark-all-read'),
            onPressed: () => _run(api.markAllRead),
            child: const Text('Mark all read'),
          ),
        ],
      ),
      body: FutureBuilder<(List<AppNotification>, int)>(
        future: _items,
        builder: (context, snap) {
          if (snap.hasError) {
            return Center(
              child: Text(
                'Could not load notifications.',
                style: TextStyle(color: theme.colorScheme.error),
              ),
            );
          }
          final items = snap.data?.$1;
          if (items == null) {
            return const Center(child: CircularProgressIndicator());
          }
          if (items.isEmpty) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(SarvixSpacing.xl),
                child: Text(
                  'No notifications. Reminders you set on notes, tasks and '
                  'events appear here.',
                  textAlign: TextAlign.center,
                ),
              ),
            );
          }
          return RefreshIndicator(
            onRefresh: () async => _reload(),
            child: ListView(
              padding: const EdgeInsets.all(SarvixSpacing.lg),
              children: [
                for (final n in items)
                  Card(
                    color: n.read
                        ? null
                        : theme.colorScheme.primaryContainer.withValues(
                            alpha: 0.35,
                          ),
                    child: ListTile(
                      key: Key('notification-${n.id}'),
                      leading: Icon(
                        n.read
                            ? Icons.notifications_none
                            : Icons.notifications_active,
                        color: n.read ? null : theme.colorScheme.primary,
                      ),
                      title: Text(
                        n.title,
                        style: n.read
                            ? null
                            : const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: Text(
                        [
                          if (n.body.isNotEmpty) n.body,
                          instantLabel(n.createdAt, twelveHour: twelve),
                        ].join('\n'),
                      ),
                      isThreeLine: n.body.isNotEmpty,
                      onTap: n.read
                          ? null
                          : () => _run(() => api.setRead(n.id, true)),
                      trailing: PopupMenuButton<String>(
                        key: Key('notification-menu-${n.id}'),
                        onSelected: (choice) => switch (choice) {
                          'read' => _run(() => api.setRead(n.id, !n.read)),
                          'dismiss' => _run(() => api.dismiss(n.id)),
                          _ => _run(
                            () => api.snooze(n.id, int.parse(choice)),
                            'Snoozed.',
                          ),
                        },
                        itemBuilder: (_) => [
                          if (n.canSnooze) ...const [
                            PopupMenuItem(
                              value: '10',
                              child: Text('Snooze 10 minutes'),
                            ),
                            PopupMenuItem(
                              value: '60',
                              child: Text('Snooze 1 hour'),
                            ),
                            PopupMenuItem(
                              value: '1440',
                              child: Text('Snooze 1 day'),
                            ),
                          ],
                          PopupMenuItem(
                            value: 'read',
                            child: Text(n.read ? 'Mark unread' : 'Mark read'),
                          ),
                          const PopupMenuItem(
                            value: 'dismiss',
                            child: Text('Dismiss'),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}
