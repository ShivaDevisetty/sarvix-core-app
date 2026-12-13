import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme/tokens.g.dart';
import 'generator_screen.dart';
import 'item_screens.dart';
import 'session.dart';
import 'vault_data.dart';
import 'vault_gate.dart';
import 'vault_settings.dart';

enum VaultView { all, favourites, reviewDue, archived, trash }

const _viewLabels = {
  VaultView.all: 'All',
  VaultView.favourites: 'Favourites',
  VaultView.reviewDue: 'Review due',
  VaultView.archived: 'Archived',
  VaultView.trash: 'Trash',
};

/// The Vault tab: passwords and secrets, behind the Vault gate.
class VaultScreen extends StatelessWidget {
  const VaultScreen({super.key});

  @override
  Widget build(BuildContext context) =>
      const VaultGate(module: 'Vault', child: _VaultList());
}

class _VaultList extends ConsumerStatefulWidget {
  const _VaultList();
  @override
  ConsumerState<_VaultList> createState() => _VaultListState();
}

class _VaultListState extends ConsumerState<_VaultList> {
  VaultView _view = VaultView.all;
  String _query = '';

  List<VaultRow> _filter(List<VaultRow> rows) {
    final today = todayIso();
    final q = _query.trim().toLowerCase();
    return rows.where((r) {
      final i = r.item;
      final inView = switch (_view) {
        VaultView.trash => i.deletedAt != null,
        _ when i.deletedAt != null => false,
        VaultView.archived => i.archived,
        _ when i.archived => false,
        VaultView.favourites => i.favorite,
        VaultView.reviewDue =>
          i.reviewAt != null && i.reviewAt!.compareTo(today) <= 0,
        VaultView.all => true,
      };
      if (!inView) return false;
      if (q.isEmpty) return true;
      final b = r.browse;
      return [
        b.title,
        b.username ?? '',
        b.url ?? '',
        ...b.tags,
        r.template.label,
      ].any((s) => s.toLowerCase().contains(q));
    }).toList()..sort(
      (a, b) =>
          a.browse.title.toLowerCase().compareTo(b.browse.title.toLowerCase()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final rows = ref.watch(vaultItemsProvider);
    final today = todayIso();
    return Scaffold(
      appBar: AppBar(
        title: const Text('Vault'),
        actions: [
          IconButton(
            tooltip: 'Password generator',
            icon: const Icon(Icons.casino_outlined),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => const GeneratorScreen()),
            ),
          ),
          IconButton(
            tooltip: 'Vault settings',
            icon: const Icon(Icons.settings_outlined),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => const VaultSettingsScreen(),
              ),
            ),
          ),
          IconButton(
            key: const Key('vault-lock'),
            tooltip: 'Lock',
            icon: const Icon(Icons.lock_outline),
            onPressed: () => ref.read(vaultSessionProvider.notifier).lock(),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton(
        key: const Key('vault-add'),
        heroTag: null,
        tooltip: 'Add item',
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const ItemEditorScreen()),
        ),
        child: const Icon(Icons.add),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(
              SarvixSpacing.lg,
              SarvixSpacing.sm,
              SarvixSpacing.lg,
              0,
            ),
            child: TextField(
              key: const Key('vault-search'),
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search),
                hintText: 'Search the Vault',
              ),
              onChanged: (v) => setState(() => _query = v),
            ),
          ),
          SizedBox(
            height: 56,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(
                horizontal: SarvixSpacing.lg,
                vertical: SarvixSpacing.sm,
              ),
              children: [
                for (final v in VaultView.values)
                  Padding(
                    padding: const EdgeInsets.only(right: SarvixSpacing.sm),
                    child: ChoiceChip(
                      label: Text(_viewLabels[v]!),
                      selected: _view == v,
                      onSelected: (_) => setState(() => _view = v),
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child: rows.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text(vaultError(e))),
              data: (all) {
                final list = _filter(all);
                if (list.isEmpty) {
                  return Center(
                    child: Padding(
                      padding: const EdgeInsets.all(SarvixSpacing.xl),
                      child: Text(
                        all.isEmpty
                            ? 'Your Vault is empty. Add a login, card or '
                                  'note with +. To bring in passwords from '
                                  'another manager, use Import on the web.'
                            : 'Nothing here.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                  );
                }
                return RefreshIndicator(
                  onRefresh: () => ref.refresh(vaultItemsProvider.future),
                  child: ListView.builder(
                    itemCount: list.length,
                    itemBuilder: (_, i) {
                      final r = list[i];
                      final due =
                          r.item.reviewAt != null &&
                          r.item.reviewAt!.compareTo(today) <= 0;
                      final subtitle = [
                        ?r.browse.username,
                        ?r.browse.hint,
                        if (r.browse.username == null && r.browse.hint == null)
                          r.template.label,
                      ].join(' · ');
                      return ListTile(
                        key: Key('vault-item-${r.id}'),
                        leading: Text(
                          r.template.icon,
                          style: const TextStyle(fontSize: 24),
                        ),
                        title: Text(r.browse.title),
                        subtitle: Text(subtitle),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (due)
                              const Tooltip(
                                message: 'Review due',
                                child: Icon(Icons.schedule, size: 18),
                              ),
                            if (r.item.favorite)
                              const Icon(Icons.star, size: 18),
                          ],
                        ),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (_) => ItemDetailScreen(id: r.id),
                          ),
                        ),
                      );
                    },
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
