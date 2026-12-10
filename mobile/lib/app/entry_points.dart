import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:home_widget/home_widget.dart';
import 'package:quick_actions/quick_actions.dart';

import '../api/productivity.dart';

/// Ways into the app from outside it (docs/adr/0018): `sarvix://` links,
/// long-press app shortcuts, home-screen and lock-screen widgets, the
/// Android Quick Settings tile and iOS App Intents (Shortcuts, Back Tap).
enum EntryAction {
  addTask,
  newNote,
  addExpense,
  today,
  calendar,
  vault,
  search,
}

/// `sarvix://task/new`, `sarvix://note/new`, `sarvix://expense/new`,
/// `sarvix://today`,
/// `sarvix://calendar`, `sarvix://vault`, `sarvix://search`.
EntryAction? parseEntry(Uri uri) {
  if (uri.scheme != 'sarvix') return null;
  final path = [
    uri.host,
    ...uri.pathSegments,
  ].where((s) => s.isNotEmpty).join('/');
  return switch (path) {
    'task/new' || 'add-task' => EntryAction.addTask,
    'note/new' || 'new-note' => EntryAction.newNote,
    'expense/new' || 'add-expense' => EntryAction.addExpense,
    'today' || 'home' => EntryAction.today,
    'calendar' => EntryAction.calendar,
    'vault' => EntryAction.vault,
    'search' => EntryAction.search,
    _ => null,
  };
}

/// Where links arrive from. The real source listens to the native side;
/// tests use a stream controller.
abstract class EntrySource {
  Future<Uri?> initial();
  Stream<Uri> get links;
  void dispose() {}
}

class PlatformEntrySource implements EntrySource {
  PlatformEntrySource() {
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'open' && call.arguments is String) {
        final uri = Uri.tryParse(call.arguments as String);
        if (uri != null) _controller.add(uri);
      }
    });
    if (!kIsWeb) _shortcuts().ignore();
  }

  /// Long-press shortcuts on the app icon.
  Future<void> _shortcuts() async {
    try {
      const actions = QuickActions();
      await actions.initialize((type) => _controller.add(Uri.parse(type)));
      await actions.setShortcutItems(const [
        ShortcutItem(type: 'sarvix://task/new', localizedTitle: 'Add task'),
        ShortcutItem(type: 'sarvix://note/new', localizedTitle: 'New note'),
        ShortcutItem(
          type: 'sarvix://expense/new',
          localizedTitle: 'Add expense',
        ),
        ShortcutItem(type: 'sarvix://search', localizedTitle: 'Search'),
        ShortcutItem(type: 'sarvix://today', localizedTitle: 'Today'),
      ]);
    } on Object {
      // Not supported here (tests, desktop).
    }
  }

  static const _channel = MethodChannel('sarvix/entry');
  final _controller = StreamController<Uri>.broadcast();

  @override
  Future<Uri?> initial() async {
    try {
      final link = await _channel.invokeMethod<String>('initial');
      return link == null ? null : Uri.tryParse(link);
    } on MissingPluginException {
      return null;
    }
  }

  @override
  Stream<Uri> get links => _controller.stream;

  @override
  void dispose() => _controller.close();
}

final entrySourceProvider = Provider<EntrySource>((ref) {
  final source = PlatformEntrySource();
  ref.onDispose(source.dispose);
  return source;
});

// --- Widgets -----------------------------------------------------------------------

/// What the home-screen and lock-screen widgets show. Only today's events
/// and tasks, never the Vault, My IDs or health values; with titles hidden
/// it shows counts only ("3 tasks today").
@visibleForTesting
Map<String, String> widgetSummary(HomeData home, {required bool showTitles}) {
  final tasks = [
    ...home.myDay,
    ...home.dueToday.where((t) => !home.myDay.any((m) => m.id == t.id)),
  ].where((t) => !t.completed).toList();
  final events = home.events;
  String count(int n, String one, String many) => n == 0
      ? 'No $many'
      : n == 1
      ? '1 $one'
      : '$n $many';
  final lines = <String>[
    if (showTitles) ...[
      for (final e in events.take(3)) e.title,
      for (final t in tasks.take(3 - events.take(3).length)) t.title,
    ],
  ];
  return {
    'summary':
        '${count(events.length, 'event', 'events')} · ${count(tasks.length, 'task', 'tasks')} today',
    'line1': lines.isNotEmpty ? lines[0] : '',
    'line2': lines.length > 1 ? lines[1] : '',
    'line3': lines.length > 2 ? lines[2] : '',
  };
}

/// Pushes the summary to the widgets. Errors are ignored: a widget that
/// isn't placed has nothing to update.
Future<void> publishWidgets(HomeData home, {required bool showTitles}) async {
  if (kIsWeb) return;
  try {
    await HomeWidget.setAppGroupId('group.com.sarvix.core');
    for (final e in widgetSummary(home, showTitles: showTitles).entries) {
      await HomeWidget.saveWidgetData<String>(e.key, e.value);
    }
    await HomeWidget.updateWidget(
      qualifiedAndroidName: 'com.sarvix.sarvix_core.SarvixWidgetProvider',
      iOSName: 'SarvixWidget',
    );
  } on Object {
    // No widget placed, or the platform has none.
  }
}

/// Clears the widgets on sign-out.
Future<void> clearWidgets() async {
  if (kIsWeb) return;
  try {
    for (final key in ['summary', 'line1', 'line2', 'line3']) {
      await HomeWidget.saveWidgetData<String>(
        key,
        key == 'summary' ? 'Open Sarvix to sign in' : '',
      );
    }
    await HomeWidget.updateWidget(
      qualifiedAndroidName: 'com.sarvix.sarvix_core.SarvixWidgetProvider',
      iOSName: 'SarvixWidget',
    );
  } on Object {
    // As above.
  }
}
