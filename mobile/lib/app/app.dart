import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/api_client.dart';
import '../theme/app_theme.dart';
import '../theme/tokens.g.dart';

class SarvixApp extends StatelessWidget {
  const SarvixApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Sarvix Core',
      debugShowCheckedModeBanner: false,
      theme: SarvixTheme.light(),
      darkTheme: SarvixTheme.dark(),
      themeMode: ThemeMode.system,
      home: const FoundationScreen(),
    );
  }
}

/// Placeholder home until the Phase 1 shell replaces it.
class FoundationScreen extends ConsumerWidget {
  const FoundationScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final health = ref.watch(healthProvider);
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(SarvixSpacing.xl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text('Sarvix Core', style: theme.textTheme.headlineMedium),
              const SizedBox(height: SarvixSpacing.md),
              Text(
                'Foundations are in place. Sign-in, onboarding and the app '
                'shell arrive in Phase 1.',
                style: theme.textTheme.bodyLarge?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: SarvixSpacing.xl),
              Text(switch (health) {
                AsyncData(:final value) =>
                  'API ${value.status}, database ${value.database}',
                AsyncError() => 'API unreachable',
                _ => 'Checking API...',
              }, key: const Key('health-status')),
            ],
          ),
        ),
      ),
    );
  }
}
