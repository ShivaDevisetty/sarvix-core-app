import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme/tokens.g.dart';
import '../vault/session.dart';
import '../vault/vault_data.dart' show todayIso;
import '../vault/vault_gate.dart';
import 'doc_screens.dart';
import 'ids_data.dart';
import 'templates.dart';

enum IdsFilter { active, expiring, expired, renewal, archived, trash }

const _filterLabels = {
  IdsFilter.active: 'Active',
  IdsFilter.expiring: 'Expiring',
  IdsFilter.expired: 'Expired',
  IdsFilter.renewal: 'Renewal pending',
  IdsFilter.archived: 'History',
  IdsFilter.trash: 'Trash',
};

String docState(DocRow r, int warningDays, String today) => expiryState(
  lifetime: r.doc.lifetime,
  expiryDate: r.doc.expiryDate,
  warningDays: warningDays,
  today: today,
);

/// My IDs: passports, licences and other documents, under the Vault keys.
class IdsScreen extends StatelessWidget {
  const IdsScreen({super.key});
  @override
  Widget build(BuildContext context) => const Scaffold(
    body: SafeArea(
      child: VaultGate(module: 'My IDs', child: _IdsList()),
    ),
  );
}

class _IdsList extends ConsumerStatefulWidget {
  const _IdsList();
  @override
  ConsumerState<_IdsList> createState() => _IdsListState();
}

class _IdsListState extends ConsumerState<_IdsList> {
  IdsFilter _filter = IdsFilter.active;
  String _query = '';

  bool _matches(DocRow r, int warn, String today) {
    final d = r.doc;
    final trashed = d.deletedAt != null;
    final history = d.status == 'renewed' || d.status == 'archived';
    final state = docState(r, warn, today);
    final inFilter = switch (_filter) {
      IdsFilter.trash => trashed,
      _ when trashed => false,
      IdsFilter.archived => history,
      _ when history => false,
      IdsFilter.active => true,
      IdsFilter.expiring => state == 'expiring',
      IdsFilter.expired => state == 'expired',
      IdsFilter.renewal => d.status == 'renewal_pending',
    };
    if (!inFilter) return false;
    final q = _query.trim().toLowerCase();
    return q.isEmpty ||
        [
          d.label,
          typeLabel(d.type),
          r.browse.holder ?? '',
          r.browse.member ?? '',
          r.browse.authority ?? '',
        ].any((s) => s.toLowerCase().contains(q));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final docs = ref.watch(idDocsProvider);
    final warn = ref.watch(
      vaultSessionProvider.select(
        (s) => s.status?.settings.idWarningDays ?? 90,
      ),
    );
    final today = todayIso();
    return Scaffold(
      appBar: AppBar(
        title: const Text('My IDs'),
        actions: [
          IconButton(
            tooltip: 'Lock',
            icon: const Icon(Icons.lock_outline),
            onPressed: () => ref.read(vaultSessionProvider.notifier).lock(),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton(
        key: const Key('ids-add'),
        heroTag: null,
        tooltip: 'Add document',
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const DocEditorScreen()),
        ),
        child: const Icon(Icons.add),
      ),
      body: docs.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text(vaultError(e))),
        data: (all) {
          final live = all
              .where(
                (r) =>
                    r.doc.deletedAt == null &&
                    r.doc.status != 'renewed' &&
                    r.doc.status != 'archived',
              )
              .toList();
          int count(String s) =>
              live.where((r) => docState(r, warn, today) == s).length;
          final next =
              (live
                      .where(
                        (r) =>
                            r.doc.expiryDate != null &&
                            !r.doc.lifetime &&
                            r.doc.expiryDate!.compareTo(today) >= 0,
                      )
                      .toList()
                    ..sort(
                      (a, b) => a.doc.expiryDate!.compareTo(b.doc.expiryDate!),
                    ))
                  .firstOrNull;
          final list = all.where((r) => _matches(r, warn, today)).toList()
            ..sort((a, b) {
              final ea = a.doc.expiryDate ?? '9999';
              final eb = b.doc.expiryDate ?? '9999';
              return ea.compareTo(eb);
            });
          return ListView(
            padding: const EdgeInsets.only(bottom: 88),
            children: [
              Padding(
                padding: const EdgeInsets.all(SarvixSpacing.lg),
                child: Wrap(
                  spacing: SarvixSpacing.sm,
                  runSpacing: SarvixSpacing.sm,
                  children: [
                    _Stat('Active', live.length),
                    _Stat(
                      'Expiring',
                      count('expiring'),
                      key: const Key('ids-expiring'),
                    ),
                    _Stat('Expired', count('expired')),
                    _Stat(
                      'Renewal pending',
                      live
                          .where((r) => r.doc.status == 'renewal_pending')
                          .length,
                    ),
                  ],
                ),
              ),
              if (next != null)
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: SarvixSpacing.lg,
                  ),
                  child: Text(
                    'Next to expire: ${next.doc.label}, in '
                    '${daysBetween(today, next.doc.expiryDate!)} days',
                    style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.all(SarvixSpacing.lg),
                child: TextField(
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search),
                    hintText: 'Search documents',
                  ),
                  onChanged: (v) => setState(() => _query = v),
                ),
              ),
              SizedBox(
                height: 48,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(
                    horizontal: SarvixSpacing.lg,
                  ),
                  children: [
                    for (final f in IdsFilter.values)
                      Padding(
                        padding: const EdgeInsets.only(right: SarvixSpacing.sm),
                        child: ChoiceChip(
                          label: Text(_filterLabels[f]!),
                          selected: _filter == f,
                          onSelected: (_) => setState(() => _filter = f),
                        ),
                      ),
                  ],
                ),
              ),
              if (list.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(SarvixSpacing.xl),
                  child: Text(
                    all.isEmpty
                        ? 'No documents yet. Add a passport, licence or other '
                              'ID with +; you can scan it with the camera.'
                        : 'Nothing here.',
                    textAlign: TextAlign.center,
                  ),
                ),
              for (final r in list) _DocTile(row: r, warn: warn, today: today),
            ],
          );
        },
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.label, this.value, {super.key});
  final String label;
  final int value;
  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: SarvixSpacing.lg,
        vertical: SarvixSpacing.md,
      ),
      child: Column(
        children: [
          Text('$value', style: Theme.of(context).textTheme.titleLarge),
          Text(label),
        ],
      ),
    ),
  );
}

const stateLabels = {
  'lifetime': 'No expiry',
  'none': 'No date',
  'expired': 'Expired',
  'expiring': 'Expiring soon',
  'valid': 'Valid',
};

class _DocTile extends StatelessWidget {
  const _DocTile({required this.row, required this.warn, required this.today});
  final DocRow row;
  final int warn;
  final String today;

  @override
  Widget build(BuildContext context) {
    final d = row.doc;
    final state = docState(row, warn, today);
    final colors = Theme.of(context).colorScheme;
    return ListTile(
      key: Key('doc-${d.id}'),
      leading: const Icon(Icons.badge_outlined),
      title: Text(d.label),
      subtitle: Text(
        [
          ?(row.browse.member ?? row.browse.holder),
          ?row.browse.numberHint,
          if (d.expiryDate != null && !d.lifetime) 'Expires ${d.expiryDate}',
        ].join(' · '),
      ),
      trailing: Text(
        d.status == 'renewal_pending' ? 'Renewal pending' : stateLabels[state]!,
        style: TextStyle(
          color: state == 'expired'
              ? colors.error
              : state == 'expiring'
              ? Colors.orange.shade800
              : colors.onSurfaceVariant,
        ),
      ),
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => DocDetailScreen(id: d.id)),
      ),
    );
  }
}
