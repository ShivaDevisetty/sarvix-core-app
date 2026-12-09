import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../modules/auth/auth_controller.dart';
import '../modules/auth/auth_screens.dart';
import '../modules/settings/preferences.dart';
import '../theme/app_theme.dart';
import '../theme/tokens.g.dart';
import 'shell.dart';

class SarvixApp extends ConsumerWidget {
  const SarvixApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = ref.watch(
      authControllerProvider.select((s) => s.value?.settings.theme),
    );
    return MaterialApp(
      title: 'Sarvix Core',
      debugShowCheckedModeBanner: false,
      theme: SarvixTheme.light(),
      darkTheme: SarvixTheme.dark(),
      themeMode: switch (theme) {
        'light' => ThemeMode.light,
        'dark' => ThemeMode.dark,
        _ => ThemeMode.system,
      },
      home: const AuthGate(),
    );
  }
}

/// Startup routing: signed out → welcome, new account → onboarding,
/// otherwise the app shell.
class AuthGate extends ConsumerWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    return switch (auth) {
      AsyncData(value: null) => const WelcomeScreen(),
      AsyncData(:final value?) when !value.settings.onboardingCompleted =>
        OnboardingScreen(name: value.user.name, settings: value.settings),
      AsyncData() => const AppShell(),
      AsyncError(:final error) => _StartupError(message: friendlyError(error)),
      _ => const Scaffold(body: Center(child: CircularProgressIndicator())),
    };
  }
}

class _StartupError extends ConsumerWidget {
  const _StartupError({required this.message});
  final String message;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(SarvixSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(message, textAlign: TextAlign.center),
              const SizedBox(height: SarvixSpacing.lg),
              FilledButton(
                onPressed: () => ref.invalidate(authControllerProvider),
                child: const Text('Try again'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
