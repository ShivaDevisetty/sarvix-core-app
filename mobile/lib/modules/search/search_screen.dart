import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/productivity.dart';
import '../../theme/tokens.g.dart';
import '../productivity/format.dart';

/// Global search across notes, tasks and events.
class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key});

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  Timer? _debounce;
  String _query = '';
  List<SearchHit>? _hits;

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  void _changed(String value) {
    _query = value.trim();
    _debounce?.cancel();
    if (_query.length < 2) {
      setState(() => _hits = null);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 250), () async {
      final query = _query;
      try {
        final hits = await ref.read(productivityApiProvider).search(query);
        if (mounted && query == _query) setState(() => _hits = hits);
      } on Object catch (e) {
        if (mounted) showError(context, e);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final hits = _hits;
    const groups = [
      ('note', 'Notes', Icons.description_outlined),
      ('task', 'Tasks', Icons.checklist),
      ('event', 'Events', Icons.event_outlined),
      ('file', 'Files', Icons.folder_outlined),
      ('transaction', 'Transactions', Icons.receipt_long_outlined),
      ('bill', 'Bills', Icons.event_repeat_outlined),
      ('trip', 'Trips', Icons.flight_takeoff),
      ('place', 'Places', Icons.place_outlined),
      ('milestone', 'Milestones', Icons.flag_outlined),
      ('goal', 'Goals', Icons.track_changes),
      ('health_report', 'Health reports', Icons.monitor_heart_outlined),
      ('exercise', 'Exercises', Icons.fitness_center),
    ];
    return Scaffold(
      appBar: AppBar(
        title: TextField(
          key: const Key('search-field'),
          autofocus: true,
          decoration: const InputDecoration(
            hintText: 'Search everything',
            border: InputBorder.none,
          ),
          onChanged: _changed,
        ),
      ),
      body: hits == null
          ? const Center(child: Text('Type at least two characters.'))
          : hits.isEmpty
          ? Center(child: Text('Nothing found for “$_query”.'))
          : ListView(
              padding: const EdgeInsets.all(SarvixSpacing.lg),
              children: [
                for (final (type, label, icon) in groups)
                  if (hits.any((h) => h.type == type)) ...[
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: SarvixSpacing.sm,
                      ),
                      child: Row(
                        children: [
                          Icon(icon, size: 18),
                          const SizedBox(width: SarvixSpacing.sm),
                          Text(label, style: theme.textTheme.titleSmall),
                        ],
                      ),
                    ),
                    for (final h in hits.where((h) => h.type == type))
                      Card(
                        child: ListTile(
                          title: Text(h.title.isEmpty ? 'Untitled' : h.title),
                          subtitle: h.snippet.isEmpty
                              ? null
                              : Text(
                                  h.snippet,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                          trailing: h.date == null
                              ? null
                              : Text(friendlyDate(h.date!)),
                        ),
                      ),
                  ],
              ],
            ),
    );
  }
}
