import 'package:flutter_test/flutter_test.dart';
import 'package:sarvix_core/api/api_client.dart';
import 'package:sarvix_core/api/token_store.dart';
import 'package:sarvix_core/modules/calendar/device_calendar_sync.dart';
import 'package:sarvix_core/offline/local_store.dart';

import '../auth/fake_server.dart';

/// The phone's calendars, in memory.
class FakeDeviceCalendars implements DeviceCalendars {
  bool allowed = true;
  int _ids = 0;
  final calendarsById = <String, DeviceCalendarInfo>{
    'phone1': const DeviceCalendarInfo(
      id: 'phone1',
      name: 'Family',
      readOnly: false,
    ),
  };
  final eventsById = <String, DeviceEvent>{};

  List<DeviceEvent> inCalendar(String id) =>
      eventsById.values.where((e) => e.calendarId == id).toList();

  @override
  Future<bool> requestAccess() async => allowed;
  @override
  Future<List<DeviceCalendarInfo>> calendars() async =>
      calendarsById.values.toList();
  @override
  Future<List<DeviceEvent>> events(
    String calendarId,
    DateTime from,
    DateTime to,
  ) async =>
      inCalendar(calendarId)
          .where((e) => e.end.isAfter(from) && e.start.isBefore(to))
          .toList();
  @override
  Future<String> save(DeviceEvent event) async {
    final id = event.id ?? 'd${++_ids}';
    eventsById[id] = DeviceEvent(
      id: id,
      calendarId: event.calendarId,
      title: event.title,
      description: event.description,
      location: event.location,
      start: event.start,
      end: event.end,
      allDay: event.allDay,
    );
    return id;
  }

  @override
  Future<void> delete(String calendarId, String eventId) async =>
      eventsById.remove(eventId);
  @override
  Future<String> createCalendar(String name) async {
    final id = 'phone${calendarsById.length + 1}';
    calendarsById[id] = DeviceCalendarInfo(id: id, name: name, readOnly: false);
    return id;
  }
}

void main() {
  late FakeServer server;
  late FakeDeviceCalendars phone;
  late DeviceCalendarSync sync;

  setUp(() async {
    server = FakeServer(onboarded: true);
    phone = FakeDeviceCalendars();
    final api = SarvixApi(
      baseUrl: 'http://sarvix.test',
      tokens: MemoryTokenStore(server.issueToken()),
      client: server.client,
    );
    sync = DeviceCalendarSync(
      api,
      phone,
      MemoryLocalStore(),
      now: () => DateTime.utc(2026, 12, 10, 8),
    );
  });

  test('does nothing until turned on, and needs calendar access', () async {
    server.events.add({
      'id': 'e1',
      'title': 'Dentist',
      'allDay': false,
      'startDate': '2026-12-15',
      'startTime': '09:00',
      'endDate': '2026-12-15',
      'endTime': '09:30',
    });
    expect((await sync.sync()).exported, 0);
    phone.allowed = false;
    expect(await sync.enable(), isFalse);
    expect((await sync.settings()).enabled, isFalse);
  });

  test('copies Sarvix events to a Sarvix calendar on the phone, and follows edits and deletes', () async {
    server.events.add({
      'id': 'e1',
      'title': 'Dentist',
      'allDay': false,
      'startDate': '2026-12-15',
      'startTime': '09:00',
      'endDate': '2026-12-15',
      'endTime': '09:30',
    });
    await sync.enable();
    expect((await sync.sync()).exported, 1);
    final exportId = (await sync.settings()).exportCalendarId!;
    expect(phone.calendarsById[exportId]!.name, 'Sarvix');
    expect(phone.inCalendar(exportId).single.title, 'Dentist');
    expect(
      phone.inCalendar(exportId).single.start,
      DateTime.utc(2026, 12, 15, 9),
    );

    expect((await sync.sync()).exported, 0, reason: 'nothing changed');

    server.events.single['title'] = 'Dentist (moved)';
    expect((await sync.sync()).exported, 1);
    expect(phone.inCalendar(exportId).single.title, 'Dentist (moved)');

    server.events.clear();
    expect((await sync.sync()).removed, 1);
    expect(phone.inCalendar(exportId), isEmpty);
  });

  test('other modules\' events go to the phone only when chosen, with generic titles', () async {
    server.events.add({
      'id': 'e9',
      'title': 'Passport P1234567 expires',
      'allDay': true,
      'startDate': '2027-03-01',
      'endDate': '2027-03-01',
      'managedBy': 'ids',
    });
    await sync.enable();
    await sync.sync();
    expect(phone.eventsById, isEmpty);
    await sync.saveSettings(
      (await sync.settings()).copyWith(exportModules: ['ids']),
    );
    await sync.sync();
    final copy = phone.eventsById.values.single;
    expect(copy.title, 'Document renewal');
    expect(copy.allDay, isTrue);
  });

  test(
    'brings a phone calendar into Sarvix and keeps both sides in step',
    () async {
      await phone.save(
        DeviceEvent(
          calendarId: 'phone1',
          title: 'School play',
          start: DateTime.utc(2026, 12, 18, 13),
          end: DateTime.utc(2026, 12, 18, 15),
          allDay: false,
        ),
      );
      await sync.enable();
      await sync.setImported(phone.calendarsById['phone1']!, true);
      final sarvixCalendar = server.calendars.single['id'];
      expect(server.calendars.single['name'], 'Family (phone)');

      expect((await sync.sync()).imported, 1);
      final event = server.events.single;
      expect(event['calendarId'], sarvixCalendar);
      expect(event['title'], 'School play');
      // Imported events are not copied back into the phone's Sarvix calendar.
      expect(
        phone.eventsById.values.where((e) => e.calendarId != 'phone1'),
        isEmpty,
      );

      await sync.sync(); // records the Sarvix side
      // Changed on the phone: Sarvix follows.
      final onPhone = phone.inCalendar('phone1').single;
      await phone.save(
        DeviceEvent(
          id: onPhone.id,
          calendarId: 'phone1',
          title: 'School play (hall B)',
          start: onPhone.start,
          end: onPhone.end,
          allDay: false,
        ),
      );
      expect((await sync.sync()).imported, 1);
      expect(server.events.single['title'], 'School play (hall B)');

      await sync.sync();
      // Changed in Sarvix: the phone follows.
      server.events.single['title'] = 'School play, hall B';
      expect((await sync.sync()).exported, 1);
      expect(phone.inCalendar('phone1').single.title, 'School play, hall B');

      // Deleted on the phone: removed in Sarvix.
      phone.eventsById.clear();
      expect((await sync.sync()).removed, 1);
      expect(server.events, isEmpty);

      // Stopping the import removes the Sarvix copy of the calendar.
      await sync.setImported(phone.calendarsById['phone1']!, false);
      expect(server.calendars, isEmpty);
    },
  );

  test('turning it off removes the copies from the phone', () async {
    server.events.add({
      'id': 'e1',
      'title': 'Dentist',
      'allDay': true,
      'startDate': '2026-12-15',
      'endDate': '2026-12-15',
    });
    await sync.enable();
    await sync.sync();
    expect(phone.eventsById, hasLength(1));
    await sync.disable();
    expect(phone.eventsById, isEmpty);
    expect((await sync.settings()).enabled, isFalse);
  });
}
