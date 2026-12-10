import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/productivity.dart';
import '../../theme/tokens.g.dart';
import '../productivity/format.dart';
import 'calendar_sync_screen.dart';

/// Calendar agenda, one month at a time, with event creation.
class CalendarScreen extends ConsumerStatefulWidget {
  const CalendarScreen({super.key});

  @override
  ConsumerState<CalendarScreen> createState() => _CalendarScreenState();
}

class _CalendarScreenState extends ConsumerState<CalendarScreen> {
  DateTime _month = DateTime(DateTime.now().year, DateTime.now().month);
  late Future<List<Occurrence>> _items = _load();

  Future<List<Occurrence>> _load() => ref
      .read(productivityApiProvider)
      .occurrences(ymd(_month), ymd(DateTime(_month.year, _month.month + 1)));

  void _reload() {
    ref.invalidate(homeProvider);
    setState(() {
      _items = _load();
    });
  }

  void _shift(int months) {
    _month = DateTime(_month.year, _month.month + months);
    _reload();
  }

  Future<void> _create() async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const _NewEventSheet(),
    );
    if (saved == true) _reload();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final twelve = ref.watch(twelveHourProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Calendar'),
        actions: [
          IconButton(
            key: const Key('calendar-sync'),
            tooltip: 'Calendar sync',
            icon: const Icon(Icons.sync),
            onPressed: () async {
              await Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const CalendarSyncScreen(),
                ),
              );
              _reload();
            },
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('new-event'),
        onPressed: _create,
        icon: const Icon(Icons.add),
        label: const Text('New event'),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: SarvixSpacing.sm),
            child: Row(
              children: [
                IconButton(
                  tooltip: 'Previous month',
                  icon: const Icon(Icons.chevron_left),
                  onPressed: () => _shift(-1),
                ),
                Expanded(
                  child: Text(
                    monthTitle(_month),
                    key: const Key('month-title'),
                    textAlign: TextAlign.center,
                    style: theme.textTheme.titleMedium,
                  ),
                ),
                IconButton(
                  tooltip: 'Next month',
                  icon: const Icon(Icons.chevron_right),
                  onPressed: () => _shift(1),
                ),
              ],
            ),
          ),
          Expanded(
            child: FutureBuilder<List<Occurrence>>(
              future: _items,
              builder: (context, snap) {
                if (snap.hasError) {
                  return Center(
                    child: Text(
                      'Could not load events.',
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                  );
                }
                final items = snap.data;
                if (items == null) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (items.isEmpty) {
                  return const Center(child: Text('No events this month.'));
                }
                // Group by start date (multi-day events show on their first day).
                final byDate = <String, List<Occurrence>>{};
                for (final o in items) {
                  final day = o.startDate.compareTo(ymd(_month)) < 0
                      ? ymd(_month)
                      : o.startDate;
                  (byDate[day] ??= []).add(o);
                }
                final days = byDate.keys.toList()..sort();
                return ListView(
                  padding: const EdgeInsets.fromLTRB(
                    SarvixSpacing.lg,
                    0,
                    SarvixSpacing.lg,
                    96,
                  ),
                  children: [
                    for (final day in days) ...[
                      Padding(
                        padding: const EdgeInsets.only(
                          top: SarvixSpacing.lg,
                          bottom: SarvixSpacing.xs,
                        ),
                        child: Text(
                          friendlyDate(day),
                          style: theme.textTheme.titleSmall,
                        ),
                      ),
                      for (final o in byDate[day]!)
                        Card(
                          child: ListTile(
                            leading: CircleAvatar(
                              radius: 6,
                              backgroundColor: swatch(
                                o.color,
                                theme.colorScheme,
                              ),
                            ),
                            title: Text(o.title),
                            subtitle: Text(
                              [
                                o.allDay
                                    ? 'All day'
                                    : '${clockOf(o.startsAt, twelveHour: twelve)} – ${clockOf(o.endsAt, twelveHour: twelve)}',
                                if (o.location != null) o.location!,
                              ].join(' · '),
                            ),
                            trailing: o.recurring
                                ? const Icon(Icons.repeat, size: 18)
                                : null,
                            onTap: () => _showEvent(o, twelve),
                          ),
                        ),
                    ],
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _showEvent(Occurrence o, bool twelve) async {
    final delete = await showModalBottomSheet<bool>(
      context: context,
      builder: (context) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(SarvixSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(o.title, style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: SarvixSpacing.sm),
              Text(
                o.allDay
                    ? '${friendlyDate(o.startDate)}${o.endDate == o.startDate ? '' : ' – ${friendlyDate(o.endDate)}'}, all day'
                    : '${instantLabel(o.startsAt, twelveHour: twelve)} – ${clockOf(o.endsAt, twelveHour: twelve)}',
              ),
              if (o.location != null) Text(o.location!),
              if (o.recurring) const Text('Repeats'),
              const SizedBox(height: SarvixSpacing.lg),
              Text(
                o.managedBy == null
                    ? 'Edit events on the web for now.'
                    : 'Kept up to date by ${managedOwner(o.managedBy!)}. Change it there.',
                key: const Key('event-managed'),
                style: TextStyle(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: SarvixSpacing.md),
              if (o.managedBy == null)
                OutlinedButton.icon(
                  key: const Key('event-delete'),
                  onPressed: () => Navigator.of(context).pop(true),
                  icon: const Icon(Icons.delete_outline),
                  label: Text(
                    o.recurring ? 'Delete every occurrence' : 'Delete event',
                  ),
                ),
            ],
          ),
        ),
      ),
    );
    if (delete != true) return;
    try {
      await ref.read(productivityApiProvider).deleteEvent(o.eventId);
      _reload();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }
}

class _NewEventSheet extends ConsumerStatefulWidget {
  const _NewEventSheet();

  @override
  ConsumerState<_NewEventSheet> createState() => _NewEventSheetState();
}

class _NewEventSheetState extends ConsumerState<_NewEventSheet> {
  final _title = TextEditingController();
  final _location = TextEditingController();
  bool _allDay = false;
  DateTime _date = DateTime.now();
  TimeOfDay _start = const TimeOfDay(hour: 9, minute: 0);
  TimeOfDay _end = const TimeOfDay(hour: 10, minute: 0);
  int? _reminder = 10;
  String _repeat = 'none';
  bool _busy = false;

  String _hhmm(TimeOfDay t) =>
      '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

  @override
  void dispose() {
    _title.dispose();
    _location.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_title.text.trim().isEmpty) return;
    setState(() => _busy = true);
    final day = ymd(_date);
    final endsNextDay =
        !_allDay &&
        (_end.hour * 60 + _end.minute) <= (_start.hour * 60 + _start.minute);
    try {
      await ref.read(productivityApiProvider).createEvent({
        'title': _title.text.trim(),
        'allDay': _allDay,
        'startDate': day,
        'endDate': endsNextDay ? addDaysYmd(day, 1) : day,
        if (!_allDay) 'startTime': _hhmm(_start),
        if (!_allDay) 'endTime': _hhmm(_end),
        if (_location.text.trim().isNotEmpty) 'location': _location.text.trim(),
        'reminderMinutes': [?_reminder],
        if (_repeat != 'none') 'recurrence': {'freq': _repeat, 'interval': 1},
      });
      if (mounted) Navigator.of(context).pop(true);
    } on Object catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        showError(context, e);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final twelve = ref.watch(twelveHourProvider);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(SarvixSpacing.xl),
          children: [
            Text('New event', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: SarvixSpacing.md),
            TextField(
              key: const Key('event-title'),
              controller: _title,
              autofocus: true,
              decoration: const InputDecoration(labelText: 'Title'),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('All day'),
              value: _allDay,
              onChanged: (v) => setState(() => _allDay = v),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.event_outlined),
              title: Text(friendlyDate(ymd(_date))),
              onTap: () async {
                final picked = await showDatePicker(
                  context: context,
                  initialDate: _date,
                  firstDate: DateTime(_date.year - 5),
                  lastDate: DateTime(_date.year + 10),
                );
                if (picked != null) setState(() => _date = picked);
              },
            ),
            if (!_allDay)
              Row(
                children: [
                  for (final (label, isStart) in [
                    ('Starts', true),
                    ('Ends', false),
                  ])
                    Expanded(
                      child: ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(label),
                        subtitle: Text(
                          clockText(
                            _hhmm(isStart ? _start : _end),
                            twelveHour: twelve,
                          ),
                        ),
                        onTap: () async {
                          final picked = await showTimePicker(
                            context: context,
                            initialTime: isStart ? _start : _end,
                          );
                          if (picked == null) return;
                          setState(() {
                            if (isStart) {
                              _start = picked;
                              _end = TimeOfDay(
                                hour: (picked.hour + 1) % 24,
                                minute: picked.minute,
                              );
                            } else {
                              _end = picked;
                            }
                          });
                        },
                      ),
                    ),
                ],
              ),
            TextField(
              controller: _location,
              decoration: const InputDecoration(labelText: 'Location'),
            ),
            const SizedBox(height: SarvixSpacing.md),
            DropdownButtonFormField<String>(
              initialValue: _repeat,
              decoration: const InputDecoration(labelText: 'Repeat'),
              items: const [
                DropdownMenuItem(value: 'none', child: Text('Does not repeat')),
                DropdownMenuItem(value: 'daily', child: Text('Daily')),
                DropdownMenuItem(value: 'weekly', child: Text('Weekly')),
                DropdownMenuItem(value: 'monthly', child: Text('Monthly')),
                DropdownMenuItem(value: 'yearly', child: Text('Yearly')),
              ],
              onChanged: (v) => setState(() => _repeat = v ?? 'none'),
            ),
            const SizedBox(height: SarvixSpacing.md),
            DropdownButtonFormField<int?>(
              initialValue: _reminder,
              decoration: const InputDecoration(labelText: 'Reminder'),
              items: const [
                DropdownMenuItem(value: null, child: Text('None')),
                DropdownMenuItem(value: 0, child: Text('At start')),
                DropdownMenuItem(value: 10, child: Text('10 minutes before')),
                DropdownMenuItem(value: 60, child: Text('1 hour before')),
                DropdownMenuItem(value: 1440, child: Text('1 day before')),
              ],
              onChanged: (v) => setState(() => _reminder = v),
            ),
            const SizedBox(height: SarvixSpacing.xl),
            FilledButton(
              key: const Key('event-save'),
              onPressed: _busy ? null : _save,
              child: Text(_busy ? 'Saving…' : 'Save'),
            ),
          ],
        ),
      ),
    );
  }
}

/// Who keeps a read-only Calendar event up to date (server `MODULE_NAMES`).
String managedOwner(String module) => switch (module) {
  'ids' => 'My IDs',
  'fitness' => 'Fitness',
  'travel' => 'Travel',
  'journey' => 'My Journey',
  _ => 'the Vault',
};
