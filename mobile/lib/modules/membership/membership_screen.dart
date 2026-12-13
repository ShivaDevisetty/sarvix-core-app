import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../../theme/tokens.g.dart';

/// Settings › Membership (docs/adr/0017): the plan, what it includes, usage
/// and dates. Nothing can be bought in the app; paid plans say "coming soon".
class MembershipStatus {
  MembershipStatus.fromJson(Map<String, Object?> j)
    : planName = (j['plan']! as Map)['name']! as String,
      source = j['source']! as String,
      endsAt = j['endsAt'] == null
          ? null
          : DateTime.parse(j['endsAt']! as String),
      features = [
        for (final f
            in ((j['plan']! as Map)['features']! as List)
                .cast<Map<String, Object?>>())
          (f['label']! as String, f['included'] == true),
      ],
      usage = [
        for (final u
            in (j['usage'] as List? ?? const []).cast<Map<String, Object?>>())
          (u['label']! as String, u['used']! as int, u['limit'] as int?),
      ],
      announcement = j['announcement'] as String?;

  final String planName;
  final String source;
  final DateTime? endsAt;
  final List<(String, bool)> features;
  final List<(String, int, int?)> usage;
  final String? announcement;
}

final membershipProvider = FutureProvider.autoDispose<MembershipStatus>(
  (ref) async => MembershipStatus.fromJson(
    await ref.read(sarvixApiProvider).call('GET', '/api/v1/me/membership'),
  ),
);

class MembershipScreen extends ConsumerWidget {
  const MembershipScreen({super.key});

  static const _sources = {
    'free': 'Free plan',
    'trial': 'Trial',
    'complimentary': 'Complimentary',
    'paid': 'Paid',
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = ref.watch(membershipProvider);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Membership')),
      body: status.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(SarvixSpacing.lg),
            child: Text(
              e is ApiException ? e.message : 'Could not load your membership.',
            ),
          ),
        ),
        data: (m) => ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            if (m.announcement case final a?)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(SarvixSpacing.md),
                  child: Text(a),
                ),
              ),
            Text(
              'Your plan: ${m.planName}',
              key: const Key('membership-plan'),
              style: theme.textTheme.titleLarge,
            ),
            Text(
              _sources[m.source] ?? m.source,
              style: theme.textTheme.bodyMedium,
            ),
            if (m.endsAt case final end?)
              Padding(
                padding: const EdgeInsets.only(top: SarvixSpacing.sm),
                child: Text(
                  'Ends on ${MaterialLocalizations.of(context).formatMediumDate(end.toLocal())}. '
                  "After that you're back on Free and everything you added stays.",
                  key: const Key('membership-ends'),
                ),
              ),
            const SizedBox(height: SarvixSpacing.md),
            for (final (label, included) in m.features)
              ListTile(
                dense: true,
                leading: Icon(included ? Icons.check : Icons.remove),
                title: Text(label),
                subtitle: included ? null : const Text('Not included'),
              ),
            for (final (label, used, limit) in m.usage)
              ListTile(
                dense: true,
                title: Text(label),
                trailing: Text(
                  limit == null ? '$used (no limit)' : '$used of $limit',
                ),
              ),
            const SizedBox(height: SarvixSpacing.md),
            const Text('Paid plans are coming soon. Nothing is charged.'),
            const SizedBox(height: SarvixSpacing.sm),
            Text(
              'If a plan change removes a feature, what you already added stays '
              'readable and can be exported or deleted.',
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: SarvixSpacing.md),
            Text('Billing history', style: theme.textTheme.titleMedium),
            const Text('No payments yet.', key: Key('billing-empty')),
          ],
        ),
      ),
    );
  }
}
