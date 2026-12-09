import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import 'device_calendar_sync.dart';

const _modules = {
  'vault': 'Vault',
  'ids': 'My IDs',
  'fitness': 'Fitness',
  'travel': 'Travel',
  'journey': 'My Journey',
};

/// Calendar › Sync: the phone's own calendars (Apple, Google, Samsung…) and
/// the Google Calendar connection made on the web (docs/adr/0018).
class CalendarSyncScreen extends ConsumerStatefulWidget {
  const CalendarSyncScreen({super.key});

  @override
  ConsumerState<CalendarSyncScreen> createState() => _CalendarSyncScreenState();
}

class _CalendarSyncScreenState extends ConsumerState<CalendarSyncScreen> {
  DeviceSyncSettings? _settings;
  List<DeviceCalendarInfo> _calendars = const [];
  Map<String, Object?>? _google;
  String? _message;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final sync = ref.read(deviceCalendarSyncProvider);
    final settings = await sync?.settings();
    var calendars = const <DeviceCalendarInfo>[];
    if (settings?.enabled == true) {
      try {
        calendars = await ref.read(deviceCalendarsProvider).calendars();
      } on Object catch (e) {
        _message = '$e';
      }
    }
    Map<String, Object?>? google;
    try {
      google = await ref
          .read(sarvixApiProvider)
          .call('GET', '/api/v1/calendars/google');
    } on Object {
      google = null;
    }
    if (!mounted) return;
    setState(() {
      _settings = settings;
      _calendars = calendars
          .where((c) => c.id != settings?.exportCalendarId)
          .toList();
      _google = google;
    });
  }

  Future<void> _run(Future<String?> Function() fn) async {
    setState(() => _busy = true);
    try {
      final m = await fn();
      if (m != null) _message = m;
    } on Object catch (e) {
      _message = e is ApiException ? e.message : '$e';
    }
    await _load();
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final sync = ref.watch(deviceCalendarSyncProvider);
    final s = _settings;
    final google = (_google?['connection'] as Map?)?.cast<String, Object?>();
    return Scaffold(
      appBar: AppBar(title: const Text('Calendar sync')),
      body: ListView(
        children: [
          const ListTile(
            title: Text('This phone\'s calendars'),
            subtitle: Text(
              'Apple, Google, Samsung and other calendars on this phone. Nothing about them is sent to Sarvix except the events you choose to bring in.',
            ),
          ),
          if (sync == null)
            const ListTile(title: Text('Not available here.'))
          else ...[
            SwitchListTile(
              key: const Key('device-sync'),
              title: const Text('Sync with this phone'),
              value: s?.enabled ?? false,
              onChanged: _busy
                  ? null
                  : (on) => _run(() async {
                      if (on) {
                        return await sync.enable()
                            ? null
                            : 'Allow calendar access in the phone\'s settings to sync.';
                      }
                      await sync.disable();
                      return 'Stopped. The copies in the phone\'s "Sarvix" calendar were removed.';
                    }),
            ),
            if (s?.enabled == true) ...[
              const ListTile(dense: true, title: Text('Bring into Sarvix')),
              for (final c in _calendars)
                CheckboxListTile(
                  key: Key('device-cal-${c.id}'),
                  title: Text(c.name),
                  value: s!.imports.containsKey(c.id),
                  onChanged: _busy
                      ? null
                      : (on) => _run(() async {
                          await sync.setImported(c, on ?? false);
                          return null;
                        }),
                ),
              const ListTile(
                dense: true,
                title: Text('Also copy to the phone, with general titles only'),
                subtitle: Text(
                  'Your own Sarvix events are always copied to a "Sarvix" calendar.',
                ),
              ),
              for (final m in _modules.entries)
                CheckboxListTile(
                  title: Text(m.value),
                  value: s!.exportModules.contains(m.key),
                  onChanged: _busy
                      ? null
                      : (on) => _run(() async {
                          final current = await sync.settings();
                          await sync.saveSettings(
                            current.copyWith(
                              exportModules: on == true
                                  ? [...current.exportModules, m.key]
                                  : current.exportModules
                                        .where((x) => x != m.key)
                                        .toList(),
                            ),
                          );
                          return null;
                        }),
                ),
              ListTile(
                key: const Key('device-sync-now'),
                leading: const Icon(Icons.sync),
                title: const Text('Sync now'),
                subtitle: Text(
                  s!.lastSync == null
                      ? 'Never synced'
                      : 'Last synced ${s.lastSync!.toLocal()}',
                ),
                onTap: _busy
                    ? null
                    : () => _run(() async => '${await sync.sync()}'),
              ),
            ],
          ],
          const Divider(),
          const ListTile(title: Text('Google Calendar')),
          if (google == null)
            ListTile(
              subtitle: Text(
                _google?['available'] == true
                    ? 'Connect Google Calendar from Sarvix on the web (Calendar › Google Calendar). It then syncs here too.'
                    : 'Not set up on this server yet.',
              ),
            )
          else ...[
            ListTile(
              title: Text('${google['accountEmail']}'),
              subtitle: Text(
                google['status'] == 'reconnect'
                    ? 'Needs you to sign in again on the web.'
                    : 'Connected',
              ),
            ),
            ListTile(
              key: const Key('google-sync-now'),
              leading: const Icon(Icons.sync),
              title: const Text('Sync with Google now'),
              onTap: _busy
                  ? null
                  : () => _run(() async {
                      final r = await ref
                          .read(sarvixApiProvider)
                          .call('POST', '/api/v1/calendars/google/sync');
                      return 'Synced: ${r['imported']} in, ${r['exported']} out, ${r['removed']} removed.';
                    }),
            ),
          ],
          if (_message != null)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text(_message!, key: const Key('calendar-sync-message')),
            ),
        ],
      ),
    );
  }
}
