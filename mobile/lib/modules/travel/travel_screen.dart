import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/life.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/life_widgets.dart';
import '../productivity/format.dart';
import 'logic.dart';
import 'trip_screen.dart';
import 'world_map.dart';

/// Travel: the world map of visited, planned and wishlist places, and trips.
/// [sharedLink] is a maps link shared into Sarvix; it opens the place form.
class TravelScreen extends ConsumerStatefulWidget {
  const TravelScreen({super.key, this.sharedLink});
  final String? sharedLink;

  @override
  ConsumerState<TravelScreen> createState() => _TravelScreenState();
}

class _TravelScreenState extends ConsumerState<TravelScreen> {
  bool _list = false;
  final _filters = {'visited', 'planned', 'wishlist'};

  @override
  void initState() {
    super.initState();
    if (widget.sharedLink case final link?) {
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => _openPlace(context, {'link': link}),
      );
    }
  }

  Future<void> _openPlace(BuildContext context, Json place) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => PlaceSheet(place: place),
    );
    if (saved == true) ref.invalidate(travelOverviewProvider);
  }

  @override
  Widget build(BuildContext context) {
    final overview = ref.watch(travelOverviewProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Travel'),
        actions: [
          IconButton(
            key: const Key('travel-add-place'),
            tooltip: 'Add place',
            icon: const Icon(Icons.add_location_alt_outlined),
            onPressed: () => _openPlace(context, const {}),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('travel-new-trip'),
        icon: const Icon(Icons.add),
        label: const Text('New trip'),
        onPressed: () async {
          final id = await showModalBottomSheet<String>(
            context: context,
            isScrollControlled: true,
            builder: (_) => const NewTripSheet(),
          );
          if (id == null || !context.mounted) return;
          ref.invalidate(travelOverviewProvider);
          await Navigator.of(
            context,
          ).push(MaterialPageRoute<void>(builder: (_) => TripScreen(id: id)));
          ref.invalidate(travelOverviewProvider);
        },
      ),
      body: switch (overview) {
        AsyncData(:final value) => RefreshIndicator(
          onRefresh: () => ref.refresh(travelOverviewProvider.future),
          child: _body(context, value),
        ),
        AsyncError(:final error) => Center(child: Text(_message(error))),
        _ => const Center(child: CircularProgressIndicator()),
      },
    );
  }

  Widget _body(BuildContext context, Json o) {
    final theme = Theme.of(context);
    final stats = o['stats']! as Json;
    final places = jsonList(o['places']);
    final shown = places.where((p) => _filters.contains(p['status'])).toList();
    Future<void> openTrip(Json t) async {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => TripScreen(id: t['id']! as String),
        ),
      );
      ref.invalidate(travelOverviewProvider);
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        SarvixSpacing.lg,
        96,
      ),
      children: [
        StatGrid(
          tiles: [
            StatTile(
              label: 'Countries visited',
              value: '${stats['countries']}',
            ),
            StatTile(label: 'Cities visited', value: '${stats['cities']}'),
            StatTile(label: 'Trips completed', value: '${stats['trips']}'),
            StatTile(label: 'On the wishlist', value: '${stats['wishlist']}'),
          ],
        ),
        const SizedBox(height: SarvixSpacing.lg),
        Row(
          children: [
            SegmentedButton<bool>(
              segments: const [
                ButtonSegment(value: false, label: Text('Map')),
                ButtonSegment(value: true, label: Text('List')),
              ],
              selected: {_list},
              onSelectionChanged: (s) => setState(() => _list = s.first),
            ),
          ],
        ),
        const SizedBox(height: SarvixSpacing.sm),
        Wrap(
          spacing: SarvixSpacing.sm,
          children: [
            for (final e in statusLabels.entries)
              FilterChip(
                label: Text(e.value),
                selected: _filters.contains(e.key),
                onSelected: (on) => setState(
                  () => on ? _filters.add(e.key) : _filters.remove(e.key),
                ),
              ),
          ],
        ),
        const SizedBox(height: SarvixSpacing.sm),
        if (_list)
          _PlaceList(places: shown, onOpen: (p) => _openPlace(context, p))
        else
          WorldMap(
            places: shown,
            onSelectCountry: (code) {
              final existing = places
                  .where((p) => p['kind'] == 'country' && p['country'] == code)
                  .firstOrNull;
              _openPlace(
                context,
                existing ?? {'kind': 'country', 'country': code},
              );
            },
            onSelectPlace: (p) => _openPlace(context, p),
          ),
        for (final (key, title) in [
          ('current', 'Happening now'),
          ('upcoming', 'Upcoming trips'),
          ('past', 'Past trips'),
        ])
          if (jsonList(o[key]).isNotEmpty) ...[
            const SizedBox(height: SarvixSpacing.lg),
            Text(title, style: theme.textTheme.titleMedium),
            for (final t in jsonList(o[key]))
              Card(
                child: ListTile(
                  title: Text(str(t, 'name')),
                  subtitle: Text(
                    '${friendlyDate(str(t, 'startDate'))} – ${friendlyDate(str(t, 'endDate'))} · ${str(t, 'status')}',
                  ),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => openTrip(t),
                ),
              ),
          ],
      ],
    );
  }
}

String _message(Object e) =>
    e is Exception ? "Couldn't load Travel. Pull to try again." : '$e';

class _PlaceList extends StatelessWidget {
  const _PlaceList({required this.places, required this.onOpen});
  final List<Json> places;
  final ValueChanged<Json> onOpen;

  @override
  Widget build(BuildContext context) {
    if (places.isEmpty) {
      return const Padding(
        padding: EdgeInsets.all(SarvixSpacing.lg),
        child: Text('No places yet. Tap the map or "Add place".'),
      );
    }
    final b = Theme.of(context).brightness;
    return Column(
      children: [
        for (final p in places)
          ListTile(
            leading: Icon(Icons.place, color: statusColor(str(p, 'status'), b)),
            title: Text(str(p, 'name')),
            subtitle: Text('${statusLabels[p['status']]} · ${str(p, 'kind')}'),
            onTap: () => onOpen(p),
          ),
      ],
    );
  }
}

/// Add or edit a place. A pasted Google or Apple Maps link fills in the name
/// and position.
class PlaceSheet extends ConsumerStatefulWidget {
  const PlaceSheet({super.key, required this.place});

  /// An existing place, a prefilled draft, or `{'link': url}` from a share.
  final Json place;

  @override
  ConsumerState<PlaceSheet> createState() => _PlaceSheetState();
}

class _PlaceSheetState extends ConsumerState<PlaceSheet> {
  late final Json _p = {
    'kind': 'country',
    'status': 'wishlist',
    'country': 'FR',
    ...widget.place,
  }..remove('link');
  late final _name = TextEditingController(text: str(_p, 'name'));
  late final _link = TextEditingController(text: str(widget.place, 'link'));
  late final _notes = TextEditingController(text: str(_p, 'notes'));
  String? _linkNote;
  bool _busy = false;

  bool get _editing => _p['id'] != null;

  @override
  void initState() {
    super.initState();
    if (_link.text.isNotEmpty) _applyLink(_link.text);
  }

  @override
  void dispose() {
    _name.dispose();
    _link.dispose();
    _notes.dispose();
    super.dispose();
  }

  void _readLink(String text) => setState(() => _applyLink(text));

  void _applyLink(String text) {
    final parsed = parseMapLink(text);
    if (parsed.lat != null) {
      _p['lat'] = parsed.lat;
      _p['lng'] = parsed.lng;
      if (_p['kind'] == 'country') _p['kind'] = 'point';
    }
    if (parsed.name != null && _name.text.isEmpty) _name.text = parsed.name!;
    _linkNote = parsed.lat != null
        ? 'Position read from the link.'
        : parsed.provider == 'other'
        ? 'Not a map link.'
        : 'This link has no position. It is kept as a link.';
  }

  Future<void> _save(Map<String, String> names) async {
    final kind = str(_p, 'kind');
    final name = kind == 'country'
        ? names[_p['country']] ?? str(_p, 'country')
        : _name.text.trim();
    if (name.isEmpty) return;
    final link = _link.text.trim();
    final body = <String, Object?>{
      'kind': kind,
      'name': name,
      'country': _p['country'],
      'status': _p['status'],
      'notes': _notes.text,
      if (kind != 'country') 'lat': _p['lat'],
      if (kind != 'country') 'lng': _p['lng'],
      if (link.startsWith('http') && !_editing)
        'links': [
          {'label': 'Map', 'url': link},
        ],
    };
    setState(() => _busy = true);
    try {
      final api = ref.read(lifeApiProvider);
      if (_editing) {
        await api.updatePlace(_p['id']! as String, body);
      } else {
        await api.createPlace(body);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final names = ref.watch(countryNamesProvider).value ?? const {};
    final kind = str(_p, 'kind');
    return Padding(
      padding: EdgeInsets.only(
        left: SarvixSpacing.lg,
        right: SarvixSpacing.lg,
        top: SarvixSpacing.lg,
        bottom: MediaQuery.viewInsetsOf(context).bottom + SarvixSpacing.lg,
      ),
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              _editing ? str(_p, 'name') : 'Add place',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: SarvixSpacing.md),
            DropdownButtonFormField<String>(
              initialValue: kind,
              decoration: const InputDecoration(labelText: 'Kind'),
              items: const [
                DropdownMenuItem(value: 'country', child: Text('Country')),
                DropdownMenuItem(value: 'city', child: Text('City')),
                DropdownMenuItem(value: 'point', child: Text('Place')),
              ],
              onChanged: (v) => setState(() => _p['kind'] = v),
            ),
            DropdownButtonFormField<String>(
              key: const Key('place-status'),
              initialValue: str(_p, 'status'),
              decoration: const InputDecoration(labelText: 'Status'),
              items: [
                for (final e in statusLabels.entries)
                  DropdownMenuItem(value: e.key, child: Text(e.value)),
              ],
              onChanged: (v) => setState(() => _p['status'] = v),
            ),
            if (names.isNotEmpty)
              DropdownButtonFormField<String>(
                key: const Key('place-country'),
                initialValue: names.containsKey(_p['country'])
                    ? _p['country'] as String
                    : null,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Country'),
                items: [
                  for (final e in names.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) => setState(() => _p['country'] = v),
              ),
            if (kind != 'country') ...[
              TextField(
                key: const Key('place-name'),
                controller: _name,
                decoration: const InputDecoration(labelText: 'Name'),
              ),
              TextField(
                key: const Key('place-link'),
                controller: _link,
                decoration: InputDecoration(
                  labelText: 'Google or Apple Maps link',
                  helperText: _linkNote,
                ),
                onChanged: (v) => v.startsWith('http') ? _readLink(v) : null,
              ),
            ],
            TextField(
              controller: _notes,
              decoration: const InputDecoration(labelText: 'Notes'),
              maxLines: 3,
              minLines: 1,
            ),
            const SizedBox(height: SarvixSpacing.lg),
            Row(
              children: [
                if (_editing)
                  TextButton(
                    onPressed: _busy
                        ? null
                        : () async {
                            await ref
                                .read(lifeApiProvider)
                                .deletePlace(_p['id']! as String);
                            if (context.mounted) {
                              Navigator.of(context).pop(true);
                            }
                          },
                    child: const Text('Delete'),
                  ),
                const Spacer(),
                FilledButton(
                  key: const Key('place-save'),
                  onPressed: _busy ? null : () => _save(names),
                  child: const Text('Save'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// Name, dates and currency; returns the new trip's id.
class NewTripSheet extends ConsumerStatefulWidget {
  const NewTripSheet({super.key});

  @override
  ConsumerState<NewTripSheet> createState() => _NewTripSheetState();
}

class _NewTripSheetState extends ConsumerState<NewTripSheet> {
  final _name = TextEditingController();
  String _start = ymd(DateTime.now());
  String _end = ymd(DateTime.now());
  String _currency = 'EUR';
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    if (_name.text.trim().isEmpty) {
      return setState(() => _error = 'Give the trip a name.');
    }
    if (_end.compareTo(_start) < 0) {
      return setState(() => _error = 'The trip ends before it starts.');
    }
    try {
      final t = await ref.read(lifeApiProvider).createTrip({
        'name': _name.text.trim(),
        'startDate': _start,
        'endDate': _end,
        'currency': _currency,
      });
      if (mounted) Navigator.of(context).pop(t['id']);
    } catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(
      left: SarvixSpacing.lg,
      right: SarvixSpacing.lg,
      top: SarvixSpacing.lg,
      bottom: MediaQuery.viewInsetsOf(context).bottom + SarvixSpacing.lg,
    ),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('New trip', style: Theme.of(context).textTheme.titleLarge),
        if (_error != null)
          Text(
            _error!,
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
        TextField(
          key: const Key('trip-name'),
          controller: _name,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Name'),
        ),
        DateField(
          label: 'Starts',
          value: _start,
          onChanged: (v) => setState(() {
            _start = v!;
            if (_end.compareTo(_start) < 0) _end = _start;
          }),
        ),
        DateField(
          label: 'Ends',
          value: _end,
          onChanged: (v) => setState(() => _end = v!),
        ),
        DropdownButtonFormField<String>(
          initialValue: _currency,
          decoration: const InputDecoration(labelText: 'Budget currency'),
          items: [
            for (final c in travelCurrencies)
              DropdownMenuItem(value: c, child: Text(c)),
          ],
          onChanged: (v) => setState(() => _currency = v!),
        ),
        const SizedBox(height: SarvixSpacing.lg),
        FilledButton(
          key: const Key('trip-create'),
          onPressed: _create,
          child: const Text('Create trip'),
        ),
      ],
    ),
  );
}
