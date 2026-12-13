import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/productivity.dart';
import '../../theme/tokens.g.dart';
import '../files/attachments.dart';
import '../productivity/format.dart';

/// To-Do: lists with counts, quick add, completion and task details.
class TodoScreen extends ConsumerStatefulWidget {
  const TodoScreen({super.key});

  @override
  ConsumerState<TodoScreen> createState() => _TodoScreenState();
}

class _TodoScreenState extends ConsumerState<TodoScreen> {
  TaskView _view = TaskView.myday;
  final _add = TextEditingController();
  late Future<TaskList> _list = _load();

  Future<TaskList> _load() => ref.read(productivityApiProvider).tasks(_view);

  void _reload() {
    ref.invalidate(homeProvider);
    setState(() {
      _list = _load();
    });
  }

  @override
  void dispose() {
    _add.dispose();
    super.dispose();
  }

  Future<void> _run(Future<Object?> Function() action) async {
    try {
      await action();
      _reload();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _quickAdd(String today) async {
    final title = _add.text.trim();
    if (title.isEmpty) return;
    final defaults = switch (_view) {
      TaskView.myday => {'inMyDay': true},
      TaskView.today => {'dueDate': today},
      TaskView.upcoming => {'dueDate': addDaysYmd(today, 1)},
      _ => <String, Object?>{},
    };
    _add.clear();
    await _run(
      () => ref.read(productivityApiProvider).createTask({
        'title': title,
        ...defaults,
      }),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final twelve = ref.watch(twelveHourProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('To-Do')),
      body: FutureBuilder<TaskList>(
        future: _list,
        builder: (context, snap) {
          final data = snap.data;
          return RefreshIndicator(
            onRefresh: () async => _reload(),
            child: ListView(
              padding: const EdgeInsets.all(SarvixSpacing.lg),
              children: [
                SizedBox(
                  height: 40,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    children: [
                      for (final v in TaskView.values)
                        Padding(
                          padding: const EdgeInsets.only(
                            right: SarvixSpacing.sm,
                          ),
                          child: ChoiceChip(
                            key: Key('view-${v.name}'),
                            label: Text(
                              (data?.counts[v.name] ?? 0) > 0 &&
                                      v != TaskView.completed &&
                                      v != TaskView.deleted
                                  ? '${v.label} ${data!.counts[v.name]}'
                                  : v.label,
                            ),
                            selected: _view == v,
                            onSelected: (_) {
                              _view = v;
                              _reload();
                            },
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: SarvixSpacing.md),
                if (_view != TaskView.completed && _view != TaskView.deleted)
                  TextField(
                    key: const Key('task-add'),
                    controller: _add,
                    textInputAction: TextInputAction.done,
                    decoration: InputDecoration(
                      hintText: 'Add a task',
                      suffixIcon: IconButton(
                        tooltip: 'Add',
                        icon: const Icon(Icons.add),
                        onPressed: data == null
                            ? null
                            : () => _quickAdd(data.today),
                      ),
                    ),
                    onSubmitted: data == null
                        ? null
                        : (_) => _quickAdd(data.today),
                  ),
                const SizedBox(height: SarvixSpacing.md),
                if (snap.hasError)
                  Text(
                    'Could not load tasks.',
                    style: TextStyle(color: theme.colorScheme.error),
                  )
                else if (data == null)
                  const Center(child: CircularProgressIndicator())
                else if (data.tasks.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(SarvixSpacing.xl),
                    child: Text(
                      _view == TaskView.myday
                          ? 'Nothing planned for today.'
                          : 'No tasks here.',
                      textAlign: TextAlign.center,
                    ),
                  )
                else
                  for (final task in data.tasks)
                    Card(
                      child: ListTile(
                        leading: _view == TaskView.deleted
                            ? IconButton(
                                tooltip: 'Restore',
                                icon: const Icon(Icons.restore),
                                onPressed: () => _run(
                                  () => ref
                                      .read(productivityApiProvider)
                                      .restoreTask(task.id),
                                ),
                              )
                            : Checkbox(
                                key: Key('complete-${task.id}'),
                                value: task.completed,
                                onChanged: (v) => _run(
                                  () => ref
                                      .read(productivityApiProvider)
                                      .updateTask(task.id, {
                                        'completed': v ?? false,
                                      }),
                                ),
                              ),
                        title: Text(
                          task.title,
                          style: task.completed
                              ? const TextStyle(
                                  decoration: TextDecoration.lineThrough,
                                )
                              : null,
                        ),
                        subtitle: _taskMeta(task, twelve, theme),
                        onTap: _view == TaskView.deleted
                            ? null
                            : () async {
                                await Navigator.of(context).push(
                                  MaterialPageRoute<void>(
                                    builder: (_) =>
                                        TaskDetailScreen(taskId: task.id),
                                  ),
                                );
                                _reload();
                              },
                      ),
                    ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget? _taskMeta(Task task, bool twelve, ThemeData theme) {
    final parts = [
      if (task.priority != 'none') task.priority,
      if (task.dueDate != null)
        '${friendlyDate(task.dueDate!)}'
            '${task.dueTime == null ? '' : ' ${clockText(task.dueTime!, twelveHour: twelve)}'}',
      if (task.inMyDay) 'My Day',
      if (task.repeats) 'repeats',
      if (task.subtasks.isNotEmpty)
        '${task.subtasks.where((s) => s.done).length}/${task.subtasks.length}',
      for (final t in task.tags) '#$t',
    ];
    if (parts.isEmpty) return null;
    return Text(
      parts.join(' · '),
      style: TextStyle(color: task.overdue ? theme.colorScheme.error : null),
    );
  }
}

/// One task: dates, My Day, priority, notes and subtasks.
class TaskDetailScreen extends ConsumerStatefulWidget {
  const TaskDetailScreen({super.key, required this.taskId});
  final String taskId;

  @override
  ConsumerState<TaskDetailScreen> createState() => _TaskDetailScreenState();
}

class _TaskDetailScreenState extends ConsumerState<TaskDetailScreen> {
  Task? _task;
  final _title = TextEditingController();
  final _notes = TextEditingController();
  final _subtask = TextEditingController();

  @override
  void initState() {
    super.initState();
    _fetch();
  }

  @override
  void dispose() {
    _title.dispose();
    _notes.dispose();
    _subtask.dispose();
    super.dispose();
  }

  Future<void> _fetch() async {
    try {
      _set(await ref.read(productivityApiProvider).task(widget.taskId));
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  void _set(Task task) {
    if (!mounted) return;
    setState(() => _task = task);
    if (_title.text != task.title) _title.text = task.title;
    if (_notes.text != task.notes) _notes.text = task.notes;
  }

  Future<void> _patch(Json body) async {
    try {
      _set(
        await ref.read(productivityApiProvider).updateTask(widget.taskId, body),
      );
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _pickDue() async {
    final task = _task!;
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: task.dueDate == null ? now : parseYmd(task.dueDate!),
      firstDate: DateTime(now.year - 5),
      lastDate: DateTime(now.year + 10),
    );
    if (picked != null) await _patch({'dueDate': ymd(picked)});
  }

  @override
  Widget build(BuildContext context) {
    final task = _task;
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Task'),
        actions: [
          if (task != null)
            IconButton(
              key: const Key('task-delete'),
              tooltip: 'Delete',
              icon: const Icon(Icons.delete_outline),
              onPressed: () async {
                try {
                  await ref.read(productivityApiProvider).deleteTask(task.id);
                  if (context.mounted) Navigator.of(context).pop();
                } on Object catch (e) {
                  if (context.mounted) showError(context, e);
                }
              },
            ),
        ],
      ),
      body: task == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(SarvixSpacing.xl),
              children: [
                TextField(
                  key: const Key('task-title'),
                  controller: _title,
                  style: theme.textTheme.titleLarge,
                  decoration: const InputDecoration(labelText: 'Title'),
                  onSubmitted: (v) {
                    if (v.trim().isNotEmpty) _patch({'title': v.trim()});
                  },
                ),
                SwitchListTile(
                  key: const Key('task-myday'),
                  contentPadding: EdgeInsets.zero,
                  title: const Text('In My Day'),
                  value: task.inMyDay,
                  onChanged: (v) => _patch({'inMyDay': v}),
                ),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.event_outlined),
                  title: Text(
                    task.dueDate == null
                        ? 'Add due date'
                        : 'Due ${friendlyDate(task.dueDate!)}',
                  ),
                  trailing: task.dueDate == null
                      ? null
                      : IconButton(
                          tooltip: 'Clear due date',
                          icon: const Icon(Icons.close),
                          onPressed: () => _patch({'dueDate': null}),
                        ),
                  onTap: _pickDue,
                ),
                DropdownButtonFormField<String>(
                  initialValue: task.priority,
                  decoration: const InputDecoration(labelText: 'Priority'),
                  items: [
                    for (final p in ['none', 'low', 'medium', 'high', 'urgent'])
                      DropdownMenuItem(
                        value: p,
                        child: Text(p[0].toUpperCase() + p.substring(1)),
                      ),
                  ],
                  onChanged: (v) => _patch({'priority': v}),
                ),
                const SizedBox(height: SarvixSpacing.md),
                TextField(
                  controller: _notes,
                  minLines: 2,
                  maxLines: 6,
                  decoration: const InputDecoration(labelText: 'Notes'),
                  onEditingComplete: () => _patch({'notes': _notes.text}),
                ),
                const SizedBox(height: SarvixSpacing.xl),
                Text('Subtasks', style: theme.textTheme.titleSmall),
                for (final s in task.subtasks)
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    value: s.done,
                    title: Text(s.title),
                    onChanged: (v) async {
                      try {
                        await ref.read(productivityApiProvider).updateTask(
                          s.id,
                          {'completed': v ?? false},
                        );
                        await _fetch();
                      } on Object catch (e) {
                        if (context.mounted) showError(context, e);
                      }
                    },
                  ),
                TextField(
                  key: const Key('subtask-add'),
                  controller: _subtask,
                  decoration: const InputDecoration(
                    hintText: 'Add a step',
                    prefixIcon: Icon(Icons.add),
                  ),
                  onSubmitted: (v) async {
                    if (v.trim().isEmpty) return;
                    _subtask.clear();
                    try {
                      await ref.read(productivityApiProvider).createTask({
                        'title': v.trim(),
                        'parentId': task.id,
                      });
                      await _fetch();
                    } on Object catch (e) {
                      if (context.mounted) showError(context, e);
                    }
                  },
                ),
                if (!task.deleted) ...[
                  const SizedBox(height: SarvixSpacing.lg),
                  AttachmentsSection(module: 'task', recordId: task.id),
                ],
              ],
            ),
    );
  }
}
