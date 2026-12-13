import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'api_client.dart';

// Models for the Phase 2 productivity API (contract/openapi.json): notes,
// tasks, calendar occurrences, notifications, Home and search. Only the
// fields the app shows are parsed; unknown fields are ignored.

typedef Json = Map<String, Object?>;

List<T> _list<T>(Object? raw, T Function(Json) parse) =>
    ((raw as List<Object?>?) ?? const [])
        .map((e) => parse(e! as Json))
        .toList();

DateTime? _instant(Object? raw) =>
    raw == null ? null : DateTime.parse(raw as String).toLocal();

class ChecklistItem {
  const ChecklistItem({
    required this.id,
    required this.text,
    this.done = false,
  });
  final String id;
  final String text;
  final bool done;

  factory ChecklistItem.fromJson(Json j) => ChecklistItem(
    id: j['id']! as String,
    text: j['text']! as String,
    done: j['done']! as bool,
  );

  Json toJson() => {'id': id, 'text': text, 'done': done};
}

class Note {
  const Note({
    required this.id,
    required this.title,
    required this.body,
    required this.checklist,
    required this.color,
    required this.tags,
    required this.pinned,
    required this.archived,
    required this.remindAt,
    required this.deletedAt,
    required this.updatedAt,
  });

  final String id;
  final String title;
  final String body;
  final List<ChecklistItem> checklist;
  final String color;
  final List<String> tags;
  final bool pinned;
  final bool archived;
  final DateTime? remindAt;
  final DateTime? deletedAt;
  final DateTime updatedAt;

  factory Note.fromJson(Json j) => Note(
    id: j['id']! as String,
    title: j['title']! as String,
    body: j['body']! as String,
    checklist: _list(j['checklist'], ChecklistItem.fromJson),
    color: j['color']! as String,
    tags: ((j['tags'] as List<Object?>?) ?? const []).cast<String>(),
    pinned: j['pinned']! as bool,
    archived: j['archived']! as bool,
    remindAt: _instant(j['remindAt']),
    deletedAt: _instant(j['deletedAt']),
    updatedAt: _instant(j['updatedAt'])!,
  );
}

class Subtask {
  const Subtask({required this.id, required this.title, required this.done});
  final String id;
  final String title;
  final bool done;

  factory Subtask.fromJson(Json j) => Subtask(
    id: j['id']! as String,
    title: j['title']! as String,
    done: j['completedAt'] != null,
  );
}

class Task {
  const Task({
    required this.id,
    required this.title,
    required this.notes,
    required this.priority,
    required this.tags,
    required this.dueDate,
    required this.dueTime,
    required this.inMyDay,
    required this.remindAt,
    required this.repeats,
    required this.completed,
    required this.deleted,
    required this.overdue,
    required this.subtasks,
  });

  final String id;
  final String title;
  final String notes;

  /// `none`, `low`, `medium`, `high` or `urgent`.
  final String priority;
  final List<String> tags;

  /// Local date, `YYYY-MM-DD`.
  final String? dueDate;

  /// Local time, `HH:MM`.
  final String? dueTime;
  final bool inMyDay;
  final DateTime? remindAt;
  final bool repeats;
  final bool completed;
  final bool deleted;
  final bool overdue;
  final List<Subtask> subtasks;

  factory Task.fromJson(Json j) => Task(
    id: j['id']! as String,
    title: j['title']! as String,
    notes: (j['notes'] as String?) ?? '',
    priority: j['priority']! as String,
    tags: ((j['tags'] as List<Object?>?) ?? const []).cast<String>(),
    dueDate: j['dueDate'] as String?,
    dueTime: j['dueTime'] as String?,
    inMyDay: j['inMyDay']! as bool,
    remindAt: _instant(j['remindAt']),
    repeats: j['recurrence'] != null,
    completed: j['completedAt'] != null,
    deleted: j['deletedAt'] != null,
    overdue: (j['overdue'] as bool?) ?? false,
    subtasks: _list(j['subtasks'], Subtask.fromJson),
  );
}

/// The task lists the API offers (`GET /api/v1/tasks?view=`).
enum TaskView {
  myday('My Day'),
  inbox('Inbox'),
  today('Today'),
  upcoming('Upcoming'),
  overdue('Overdue'),
  all('All open'),
  completed('Completed'),
  deleted('Recently deleted');

  const TaskView(this.label);
  final String label;
}

class TaskList {
  const TaskList({
    required this.today,
    required this.tasks,
    required this.counts,
  });
  final String today;
  final List<Task> tasks;
  final Map<String, int> counts;

  factory TaskList.fromJson(Json j) => TaskList(
    today: j['today']! as String,
    tasks: _list(j['tasks'], Task.fromJson),
    counts: (j['counts']! as Json).map(
      (k, v) => MapEntry(k, (v! as num).toInt()),
    ),
  );
}

class Occurrence {
  const Occurrence({
    required this.key,
    required this.eventId,
    required this.title,
    required this.location,
    required this.color,
    required this.allDay,
    required this.startDate,
    required this.endDate,
    required this.startsAt,
    required this.endsAt,
    required this.recurring,
    this.managedBy,
  });

  final String key;
  final String eventId;
  final String title;
  final String? location;
  final String color;
  final bool allDay;
  final String startDate;
  final String endDate;
  final DateTime startsAt;
  final DateTime endsAt;
  final bool recurring;

  /// `vault` or `ids` for events those modules keep up to date (read-only).
  final String? managedBy;

  factory Occurrence.fromJson(Json j) => Occurrence(
    key: j['key']! as String,
    eventId: j['eventId']! as String,
    title: j['title']! as String,
    location: j['location'] as String?,
    color: j['color']! as String,
    allDay: j['allDay']! as bool,
    startDate: j['startDate']! as String,
    endDate: j['endDate']! as String,
    startsAt: _instant(j['startsAt'])!,
    endsAt: _instant(j['endsAt'])!,
    recurring: j['recurring']! as bool,
    managedBy: j['managedBy'] as String?,
  );
}

class CalendarInfo {
  const CalendarInfo({
    required this.id,
    required this.name,
    required this.color,
    required this.isDefault,
  });
  final String id;
  final String name;
  final String color;
  final bool isDefault;

  factory CalendarInfo.fromJson(Json j) => CalendarInfo(
    id: j['id']! as String,
    name: j['name']! as String,
    color: j['color']! as String,
    isDefault: j['isDefault']! as bool,
  );
}

class AppNotification {
  const AppNotification({
    required this.id,
    required this.title,
    required this.body,
    required this.link,
    required this.read,
    required this.canSnooze,
    required this.createdAt,
  });

  final String id;
  final String title;
  final String body;
  final String? link;
  final bool read;
  final bool canSnooze;
  final DateTime createdAt;

  factory AppNotification.fromJson(Json j) => AppNotification(
    id: j['id']! as String,
    title: j['title']! as String,
    body: j['body']! as String,
    link: j['link'] as String?,
    read: j['read']! as bool,
    canSnooze: j['canSnooze']! as bool,
    createdAt: _instant(j['createdAt'])!,
  );
}

class HomeData {
  const HomeData({
    required this.today,
    required this.events,
    required this.myDay,
    required this.dueToday,
    required this.overdueCount,
    required this.pinnedNotes,
    required this.notifications,
    required this.unreadCount,
    this.fitness,
  });

  final String today;
  final List<Occurrence> events;
  final List<Task> myDay;
  final List<Task> dueToday;
  final int overdueCount;
  final List<Note> pinnedNotes;
  final List<AppNotification> notifications;
  final int unreadCount;

  /// Today's Fitness tiles; null when the server leaves them out.
  final HomeFitness? fitness;

  factory HomeData.fromJson(Json j) => HomeData(
    today: j['today']! as String,
    events: _list(j['events'], Occurrence.fromJson),
    myDay: _list(j['myDay'], Task.fromJson),
    dueToday: _list(j['dueToday'], Task.fromJson),
    overdueCount: (j['overdueCount']! as num).toInt(),
    pinnedNotes: _list(j['pinnedNotes'], Note.fromJson),
    notifications: _list(j['notifications'], AppNotification.fromJson),
    unreadCount: (j['unreadCount']! as num).toInt(),
    fitness: j['fitness'] == null
        ? null
        : HomeFitness.fromJson(j['fitness']! as Json),
  );
}

class HomeFitness {
  const HomeFitness({
    required this.steps,
    required this.stepGoal,
    required this.kcal,
    required this.kcalTarget,
    required this.workoutName,
    required this.workoutStatus,
  });
  final num? steps;
  final int stepGoal;
  final num kcal;
  final num kcalTarget;
  final String? workoutName;
  final String? workoutStatus;

  factory HomeFitness.fromJson(Json j) {
    final w = j['workout'] as Json?;
    return HomeFitness(
      steps: j['steps'] as num?,
      stepGoal: (j['stepGoal']! as num).toInt(),
      kcal: j['kcal']! as num,
      kcalTarget: j['kcalTarget']! as num,
      workoutName: w?['name'] as String?,
      workoutStatus: w?['status'] as String?,
    );
  }
}

class SearchHit {
  const SearchHit({
    required this.type,
    required this.id,
    required this.title,
    required this.snippet,
    required this.date,
  });

  /// `note`, `task`, `event`, `file`, `trip`, `place`, `milestone`, `goal`,
  /// `health_report` or `exercise`.
  final String type;
  final String id;
  final String title;
  final String snippet;
  final String? date;

  factory SearchHit.fromJson(Json j) => SearchHit(
    type: j['type']! as String,
    id: j['id']! as String,
    title: j['title']! as String,
    snippet: j['snippet']! as String,
    date: j['date'] as String?,
  );
}

/// Phase 2 endpoints on top of [SarvixApi].
class ProductivityApi {
  ProductivityApi(this._api);
  final SarvixApi _api;

  static String _q(Map<String, String?> params) {
    final entries = params.entries.where((e) => e.value != null);
    if (entries.isEmpty) return '';
    return '?${entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value!)}').join('&')}';
  }

  // Home and search
  Future<HomeData> home() async =>
      HomeData.fromJson(await _api.call('GET', '/api/v1/home'));

  Future<List<SearchHit>> search(String query) async => _list(
    (await _api.call('GET', '/api/v1/search${_q({'q': query})}'))['hits'],
    SearchHit.fromJson,
  );

  // Notes
  Future<List<Note>> notes({String view = 'active', String? q}) async => _list(
    (await _api.call(
      'GET',
      '/api/v1/notes${_q({'view': view, 'q': q})}',
    ))['notes'],
    Note.fromJson,
  );

  Future<Note> createNote(Json body) async =>
      Note.fromJson(await _api.call('POST', '/api/v1/notes', body: body));

  Future<Note> updateNote(String id, Json body) async =>
      Note.fromJson(await _api.call('PATCH', '/api/v1/notes/$id', body: body));

  /// Moves a note to Recently deleted (or deletes it for good if it is
  /// already there).
  Future<void> deleteNote(String id) =>
      _api.call('DELETE', '/api/v1/notes/$id');

  Future<Note> restoreNote(String id) async =>
      Note.fromJson(await _api.call('POST', '/api/v1/notes/$id/restore'));

  // Tasks
  Future<TaskList> tasks(TaskView view) async => TaskList.fromJson(
    await _api.call('GET', '/api/v1/tasks?view=${view.name}'),
  );

  Future<Task> task(String id) async =>
      Task.fromJson(await _api.call('GET', '/api/v1/tasks/$id'));

  Future<Task> createTask(Json body) async =>
      Task.fromJson(await _api.call('POST', '/api/v1/tasks', body: body));

  Future<Task> updateTask(String id, Json body) async =>
      Task.fromJson(await _api.call('PATCH', '/api/v1/tasks/$id', body: body));

  Future<void> deleteTask(String id) =>
      _api.call('DELETE', '/api/v1/tasks/$id');

  Future<Task> restoreTask(String id) async =>
      Task.fromJson(await _api.call('POST', '/api/v1/tasks/$id/restore'));

  // Calendar
  Future<List<CalendarInfo>> calendars() async => _list(
    (await _api.call('GET', '/api/v1/calendars'))['calendars'],
    CalendarInfo.fromJson,
  );

  /// Occurrences from [from] (inclusive) to [to] (exclusive), local dates.
  Future<List<Occurrence>> occurrences(String from, String to) async => _list(
    (await _api.call(
      'GET',
      '/api/v1/events${_q({'from': from, 'to': to})}',
    ))['occurrences'],
    Occurrence.fromJson,
  );

  Future<void> createEvent(Json body) =>
      _api.call('POST', '/api/v1/events', body: body);

  Future<void> deleteEvent(String id) =>
      _api.call('DELETE', '/api/v1/events/$id');

  // Notifications
  Future<(List<AppNotification>, int)> notifications() async {
    final body = await _api.call('GET', '/api/v1/notifications?limit=100');
    return (
      _list(body['notifications'], AppNotification.fromJson),
      (body['unreadCount']! as num).toInt(),
    );
  }

  Future<void> setRead(String id, bool read) =>
      _api.call('PATCH', '/api/v1/notifications/$id', body: {'read': read});

  Future<void> markAllRead() =>
      _api.call('POST', '/api/v1/notifications/read-all');

  Future<void> snooze(String id, int minutes) => _api.call(
    'POST',
    '/api/v1/notifications/$id/snooze',
    body: {'minutes': minutes},
  );

  Future<void> dismiss(String id) =>
      _api.call('DELETE', '/api/v1/notifications/$id');
}

final productivityApiProvider = Provider<ProductivityApi>(
  (ref) => ProductivityApi(ref.watch(sarvixApiProvider)),
);

/// Home dashboard data; invalidate after changes elsewhere.
final homeProvider = FutureProvider.autoDispose<HomeData>(
  (ref) => ref.watch(productivityApiProvider).home(),
);
