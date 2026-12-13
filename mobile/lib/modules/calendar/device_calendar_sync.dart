import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:device_calendar/device_calendar.dart' as dc;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/api_client.dart';
import '../../offline/local_store.dart';

typedef Json = Map<String, Object?>;

/// A calendar on the phone (iCloud and others through EventKit on iOS,
/// Google, Samsung and others through CalendarProvider on Android).
class DeviceCalendarInfo {
  const DeviceCalendarInfo({
    required this.id,
    required this.name,
    required this.readOnly,
  });
  final String id;
  final String name;
  final bool readOnly;
}

class DeviceEvent {
  const DeviceEvent({
    this.id,
    required this.calendarId,
    required this.title,
    this.description = '',
    this.location,
    required this.start,
    required this.end,
    required this.allDay,
  });
  final String? id;
  final String calendarId;
  final String title;
  final String description;
  final String? location;
  final DateTime start;
  final DateTime end;
  final bool allDay;

  /// What the content looks like, to notice changes on either side.
  String get hash => sha256
      .convert(
        utf8.encode(
          jsonEncode([
            title,
            description,
            location ?? '',
            start.toUtc().toIso8601String(),
            end.toUtc().toIso8601String(),
            allDay,
          ]),
        ),
      )
      .toString();
}

/// The phone's calendars. The real one is [PluginDeviceCalendars]; tests use a fake.
abstract class DeviceCalendars {
  Future<bool> requestAccess();
  Future<List<DeviceCalendarInfo>> calendars();
  Future<List<DeviceEvent>> events(
    String calendarId,
    DateTime from,
    DateTime to,
  );

  /// Creates or updates; returns the event id.
  Future<String> save(DeviceEvent event);
  Future<void> delete(String calendarId, String eventId);
  Future<String> createCalendar(String name);
}

class PluginDeviceCalendars implements DeviceCalendars {
  final _plugin = dc.DeviceCalendarPlugin();

  T _ok<T>(dc.Result<T> r, String what) {
    if (!r.isSuccess || r.data == null) {
      throw StateError(
        '$what failed: ${r.errors.map((e) => e.errorMessage).join('; ')}',
      );
    }
    return r.data as T;
  }

  @override
  Future<bool> requestAccess() async {
    final has = await _plugin.hasPermissions();
    if (has.data == true) return true;
    return (await _plugin.requestPermissions()).data == true;
  }

  @override
  Future<List<DeviceCalendarInfo>> calendars() async => [
    for (final c in _ok(await _plugin.retrieveCalendars(), 'Reading calendars'))
      if (c.id != null)
        DeviceCalendarInfo(
          id: c.id!,
          name: c.name ?? 'Calendar',
          readOnly: c.isReadOnly ?? true,
        ),
  ];

  @override
  Future<List<DeviceEvent>> events(
    String calendarId,
    DateTime from,
    DateTime to,
  ) async {
    final r = await _plugin.retrieveEvents(
      calendarId,
      dc.RetrieveEventsParams(startDate: from, endDate: to),
    );
    return [
      for (final e in _ok(r, 'Reading events'))
        if (e.eventId != null && e.start != null && e.end != null)
          DeviceEvent(
            id: e.eventId,
            calendarId: calendarId,
            title: e.title ?? '',
            description: e.description ?? '',
            location: e.location,
            start: e.start!.toUtc(),
            end: e.end!.toUtc(),
            allDay: e.allDay ?? false,
          ),
    ];
  }

  @override
  Future<String> save(DeviceEvent event) async {
    final e = dc.Event(
      event.calendarId,
      eventId: event.id,
      title: event.title,
      description: event.description,
      location: event.location,
      start: dc.TZDateTime.from(event.start.toUtc(), dc.UTC),
      end: dc.TZDateTime.from(event.end.toUtc(), dc.UTC),
      allDay: event.allDay,
    );
    final r = await _plugin.createOrUpdateEvent(e);
    if (r == null) throw StateError('Saving the event failed');
    return _ok(r, 'Saving the event');
  }

  @override
  Future<void> delete(String calendarId, String eventId) async {
    await _plugin.deleteEvent(calendarId, eventId);
  }

  @override
  Future<String> createCalendar(String name) async =>
      _ok(await _plugin.createCalendar(name), 'Creating the calendar');
}

/// Generic titles for events kept by other modules: nothing identifying is
/// written to the phone's calendar (docs/adr/0018).
const _genericTitles = {
  'vault': 'Password review',
  'ids': 'Document renewal',
  'fitness': 'Workout',
  'travel': 'Travel',
  'journey': 'Milestone',
};

class DeviceSyncSettings {
  const DeviceSyncSettings({
    this.enabled = false,
    this.imports = const {},
    this.exportCalendarId,
    this.exportModules = const [],
    this.lastSync,
  });

  final bool enabled;

  /// Phone calendar id → the Sarvix calendar its events are copied into.
  final Map<String, String> imports;

  /// The "Sarvix" calendar on the phone that Sarvix events are copied to.
  final String? exportCalendarId;
  final List<String> exportModules;
  final DateTime? lastSync;

  factory DeviceSyncSettings.fromJson(Json j) => DeviceSyncSettings(
    enabled: j['enabled'] == true,
    imports: {
      for (final e in ((j['imports'] as Map?) ?? {}).entries)
        '${e.key}': '${e.value}',
    },
    exportCalendarId: j['exportCalendarId'] as String?,
    exportModules: [
      for (final m in (j['exportModules'] as List?) ?? const []) '$m',
    ],
    lastSync: j['lastSync'] == null
        ? null
        : DateTime.tryParse('${j['lastSync']}'),
  );

  Json toJson() => {
    'enabled': enabled,
    'imports': imports,
    'exportCalendarId': exportCalendarId,
    'exportModules': exportModules,
    'lastSync': lastSync?.toIso8601String(),
  };

  DeviceSyncSettings copyWith({
    bool? enabled,
    Map<String, String>? imports,
    String? exportCalendarId,
    List<String>? exportModules,
    DateTime? lastSync,
  }) => DeviceSyncSettings(
    enabled: enabled ?? this.enabled,
    imports: imports ?? this.imports,
    exportCalendarId: exportCalendarId ?? this.exportCalendarId,
    exportModules: exportModules ?? this.exportModules,
    lastSync: lastSync ?? this.lastSync,
  );
}

class DeviceSyncResult {
  int imported = 0;
  int exported = 0;
  int removed = 0;
  @override
  String toString() => imported + exported + removed == 0
      ? 'Up to date.'
      : 'Synced: $imported in, $exported out, $removed removed.';
}

/// Two-way sync between Sarvix and the phone's calendars, run while the app
/// is open. The pairing of events is kept on this phone only, encrypted with
/// the offline data; no calendar account details ever reach Sarvix.
///
/// - Sarvix → phone: each occurrence in the window becomes an event in a
///   "Sarvix" calendar on the phone. Other modules' events only when chosen,
///   always with a generic title.
/// - Phone → Sarvix: chosen phone calendars are copied into Sarvix calendars.
///   The phone's calendars carry no change times, so when an event changed
///   on both sides since the last sync, the phone's version is kept.
class DeviceCalendarSync {
  DeviceCalendarSync(
    this.api,
    this.device,
    this.store, {
    DateTime Function()? now,
  }) : _now = now ?? DateTime.now;

  final SarvixApi api;
  final DeviceCalendars device;
  final LocalStore store;
  final DateTime Function() _now;

  static const _settingsKey = 'dc:settings';
  static const _linksKey = 'dc:links';

  Future<DeviceSyncSettings> settings() async {
    final raw = await store.read(_settingsKey);
    return raw == null
        ? const DeviceSyncSettings()
        : DeviceSyncSettings.fromJson(jsonDecode(raw) as Json);
  }

  Future<void> saveSettings(DeviceSyncSettings s) =>
      store.write(_settingsKey, jsonEncode(s.toJson()));

  Future<Map<String, Json>> _links() async {
    final raw = await store.read(_linksKey);
    if (raw == null) return {};
    return {
      for (final e in (jsonDecode(raw) as Map).entries)
        '${e.key}': (e.value as Map).cast<String, Object?>(),
    };
  }

  Future<void> _saveLinks(Map<String, Json> links) =>
      store.write(_linksKey, jsonEncode(links));

  /// Turns syncing on, asking the phone for calendar access.
  Future<bool> enable() async {
    if (!await device.requestAccess()) return false;
    await saveSettings((await settings()).copyWith(enabled: true));
    return true;
  }

  /// Turns syncing off; the "Sarvix" calendar's copies are removed from the phone.
  Future<void> disable() async {
    final s = await settings();
    final links = await _links();
    for (final l in links.values.where((l) => l['side'] == 'export')) {
      await device.delete('${l['deviceCalendar']}', '${l['deviceId']}');
    }
    await store.delete(_linksKey);
    await saveSettings(DeviceSyncSettings(exportModules: s.exportModules));
  }

  /// Starts or stops bringing a phone calendar into Sarvix.
  Future<void> setImported(DeviceCalendarInfo calendar, bool on) async {
    final s = await settings();
    final imports = {...s.imports};
    if (on && !imports.containsKey(calendar.id)) {
      final name = '${calendar.name} (phone)';
      final created = await api.call(
        'POST',
        '/api/v1/calendars',
        body: {
          'name': name.length > 60 ? name.substring(0, 60) : name,
          'color': 'gray',
        },
      );
      imports[calendar.id] = created['id']! as String;
    } else if (!on && imports.containsKey(calendar.id)) {
      final sarvixCalendar = imports.remove(calendar.id)!;
      await api.call('DELETE', '/api/v1/calendars/$sarvixCalendar');
      final links = await _links()
        ..removeWhere(
          (_, l) => l['deviceCalendar'] == calendar.id && l['side'] == 'import',
        );
      await _saveLinks(links);
    }
    await saveSettings(s.copyWith(imports: imports));
  }

  static String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
  static String _hm(DateTime d) =>
      '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  /// A Sarvix event body for a phone event, in the phone's local time.
  static Json eventBody(DeviceEvent e, String calendarId) {
    final start = e.start.toLocal();
    final end = e.end.toLocal();
    final lastDay = e.allDay
        ? DateTime(
            end.year,
            end.month,
            end.day,
          ).subtract(const Duration(days: 1))
        : end;
    final endDay =
        e.allDay &&
            lastDay.isBefore(DateTime(start.year, start.month, start.day))
        ? start
        : lastDay;
    return {
      'calendarId': calendarId,
      'title': e.title.trim().isEmpty
          ? '(No title)'
          : (e.title.length > 200 ? e.title.substring(0, 200) : e.title),
      'description': e.description,
      'location': e.location,
      'allDay': e.allDay,
      'startDate': _ymd(start),
      'endDate': _ymd(endDay),
      if (!e.allDay) 'startTime': _hm(start),
      if (!e.allDay) 'endTime': _hm(end),
    };
  }

  DeviceEvent _fromOccurrence(Json o, String calendarId, String? id) {
    final managed = o['managedBy'] as String?;
    final allDay = o['allDay'] == true;
    final start = DateTime.parse('${o['startsAt']}');
    final end = DateTime.parse('${o['endsAt']}');
    return DeviceEvent(
      id: id,
      calendarId: calendarId,
      title: managed == null
          ? '${o['title']}'
          : (_genericTitles[managed] ?? 'Reminder'),
      location: managed == null ? o['location'] as String? : null,
      // All-day events are stored at midnight UTC on the server; the phone
      // wants local midnight.
      start: allDay ? DateTime.parse('${o['startDate']}') : start,
      end: allDay
          ? DateTime.parse('${o['endDate']}').add(const Duration(days: 1))
          : end,
      allDay: allDay,
    );
  }

  Future<DeviceSyncResult> sync() async {
    final result = DeviceSyncResult();
    var s = await settings();
    if (!s.enabled) return result;
    final links = await _links();
    final now = _now();
    final from = now.subtract(const Duration(days: 30));
    final to = now.add(const Duration(days: 365));
    final occurrences = [
      for (final o
          in ((await api.call(
                    'GET',
                    '/api/v1/events?from=${_ymd(from)}&to=${_ymd(to)}',
                  ))['occurrences']
                  as List? ??
              const []))
        (o! as Map).cast<String, Object?>(),
    ];
    final importedSarvix = s.imports.values.toSet();

    // Phone → Sarvix, for the chosen phone calendars.
    final byEvent = {for (final o in occurrences) o['eventId']! as String: o};
    for (final entry in s.imports.entries) {
      final seen = <String>{};
      for (final e in await device.events(entry.key, from, to)) {
        final key = 'd:${e.id}';
        seen.add(key);
        final link = links[key];
        if (link == null) {
          final created = await api.call(
            'POST',
            '/api/v1/events',
            body: eventBody(e, entry.value),
          );
          // The Sarvix side's fingerprint is recorded on the next sync.
          links[key] = {
            'side': 'import',
            'deviceCalendar': entry.key,
            'deviceId': e.id,
            'eventId': created['id'],
            'deviceHash': e.hash,
            'sarvixHash': null,
          };
          result.imported++;
          continue;
        }
        final occurrence = byEvent[link['eventId']];
        final sarvixSide = occurrence == null
            ? null
            : _fromOccurrence(occurrence, entry.key, e.id);
        if (e.hash != link['deviceHash']) {
          // Changed on the phone (wins when both changed).
          await api.call(
            'PUT',
            '/api/v1/events/${link['eventId']}',
            body: eventBody(e, entry.value),
          );
          link['deviceHash'] = e.hash;
          link['sarvixHash'] = null;
          result.imported++;
        } else if (sarvixSide != null && link['sarvixHash'] == null) {
          link['sarvixHash'] = sarvixSide.hash;
        } else if (sarvixSide != null &&
            sarvixSide.hash != link['sarvixHash']) {
          // Changed in Sarvix only: write it to the phone.
          final saved = DeviceEvent(
            id: e.id,
            calendarId: entry.key,
            title: sarvixSide.title,
            description: e.description,
            location: sarvixSide.location,
            start: sarvixSide.start,
            end: sarvixSide.end,
            allDay: sarvixSide.allDay,
          );
          await device.save(saved);
          link['deviceHash'] = saved.hash;
          link['sarvixHash'] = sarvixSide.hash;
          result.exported++;
        }
      }
      // Gone from the phone: moved to the trash in Sarvix.
      for (final key
          in links.keys
              .where(
                (k) =>
                    links[k]!['side'] == 'import' &&
                    links[k]!['deviceCalendar'] == entry.key &&
                    !seen.contains(k),
              )
              .toList()) {
        try {
          await api.call('DELETE', '/api/v1/events/${links[key]!['eventId']}');
        } on ApiException catch (e) {
          if (e.statusCode != 404) rethrow;
        }
        links.remove(key);
        result.removed++;
      }
    }

    // Sarvix → phone, into the "Sarvix" calendar.
    final wanted = <String, DeviceEvent>{};
    for (final o in occurrences) {
      if (importedSarvix.contains(o['calendarId'])) continue;
      final managed = o['managedBy'] as String?;
      if (managed != null && !s.exportModules.contains(managed)) continue;
      wanted['o:${o['key']}'] = _fromOccurrence(
        o,
        s.exportCalendarId ?? '',
        null,
      );
    }
    if (wanted.isNotEmpty && s.exportCalendarId == null) {
      s = s.copyWith(exportCalendarId: await device.createCalendar('Sarvix'));
      await saveSettings(s);
    }
    for (final w in wanted.entries) {
      final link = links[w.key];
      final event = DeviceEvent(
        id: link?['deviceId'] as String?,
        calendarId: s.exportCalendarId!,
        title: w.value.title,
        location: w.value.location,
        start: w.value.start,
        end: w.value.end,
        allDay: w.value.allDay,
      );
      if (link != null && link['deviceHash'] == event.hash) continue;
      final id = await device.save(event);
      links[w.key] = {
        'side': 'export',
        'deviceCalendar': s.exportCalendarId,
        'deviceId': id,
        'deviceHash': event.hash,
      };
      result.exported++;
    }
    for (final key
        in links.keys
            .where(
              (k) => links[k]!['side'] == 'export' && !wanted.containsKey(k),
            )
            .toList()) {
      // Only occurrences inside the window are compared; older ones stay.
      final start = DateTime.tryParse(key.split(':').last);
      if (start != null && start.isBefore(from)) continue;
      await device.delete(
        '${links[key]!['deviceCalendar']}',
        '${links[key]!['deviceId']}',
      );
      links.remove(key);
      result.removed++;
    }

    await _saveLinks(links);
    await saveSettings(s.copyWith(lastSync: now));
    return result;
  }
}

final deviceCalendarsProvider = Provider<DeviceCalendars>(
  (ref) => PluginDeviceCalendars(),
);

final deviceCalendarSyncProvider = Provider<DeviceCalendarSync?>((ref) {
  final engine = ref.watch(offlineEngineProvider);
  if (engine == null) return null;
  return DeviceCalendarSync(
    ref.watch(sarvixApiProvider),
    ref.watch(deviceCalendarsProvider),
    engine.store,
  );
});
