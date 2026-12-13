import 'package:material_ui/material_ui.dart';

import '../theme/tokens.g.dart';

/// Scrollable, width-limited page used by the sign-in and setup screens.
class FormPage extends StatelessWidget {
  const FormPage({
    super.key,
    required this.title,
    this.subtitle,
    required this.children,
  });

  final String title;
  final String? subtitle;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(SarvixSpacing.xl),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(title, style: theme.textTheme.headlineSmall),
                  if (subtitle != null) ...[
                    const SizedBox(height: SarvixSpacing.sm),
                    Text(
                      subtitle!,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                  const SizedBox(height: SarvixSpacing.xl),
                  ...children,
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class ErrorBanner extends StatelessWidget {
  const ErrorBanner(this.message, {super.key});
  final String message;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: SarvixSpacing.lg),
      child: Semantics(
        liveRegion: true,
        child: Container(
          padding: const EdgeInsets.all(SarvixSpacing.md),
          decoration: BoxDecoration(
            color: colors.errorContainer,
            borderRadius: BorderRadius.circular(SarvixRadius.md),
          ),
          child: Text(
            message,
            key: const Key('form-error'),
            style: TextStyle(color: colors.onErrorContainer),
          ),
        ),
      ),
    );
  }
}

const gap = SizedBox(height: SarvixSpacing.lg);

String? requiredField(String? value) =>
    (value == null || value.trim().isEmpty) ? 'Required' : null;

String? emailField(String? value) {
  if (requiredField(value) != null) return 'Required';
  return RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(value!.trim())
      ? null
      : 'Enter a valid email address';
}

String? newPasswordField(String? value) {
  if (value == null || value.length < 10) return 'Use at least 10 characters';
  if (value.length > 128) return 'Use at most 128 characters';
  return null;
}
