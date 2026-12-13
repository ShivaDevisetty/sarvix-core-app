import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/form_widgets.dart';
import 'auth_controller.dart';

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(SarvixSpacing.xl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Spacer(),
              Text(
                'Sarvix Core',
                style: theme.textTheme.titleMedium?.copyWith(
                  color: theme.colorScheme.primary,
                ),
              ),
              const SizedBox(height: SarvixSpacing.sm),
              Text(
                'Your life admin, in one private place.',
                style: theme.textTheme.headlineMedium,
              ),
              const SizedBox(height: SarvixSpacing.md),
              Text(
                'Money, plans, notes, documents and goals, organised around '
                'you. Your data belongs to your account only.',
                style: theme.textTheme.bodyLarge?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const Spacer(),
              FilledButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const SignUpScreen()),
                ),
                child: const Text('Create an account'),
              ),
              const SizedBox(height: SarvixSpacing.md),
              OutlinedButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const SignInScreen()),
                ),
                child: const Text('Sign in'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Shared busy/error handling for the auth forms.
mixin _Submitting<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  final formKey = GlobalKey<FormState>();
  bool busy = false;
  String? error;

  Future<void> submit(Future<void> Function() action) async {
    if (!(formKey.currentState?.validate() ?? false)) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
    } on Object catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }
}

class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen>
    with _Submitting<SignInScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FormPage(
      title: 'Sign in',
      subtitle: 'Welcome back.',
      children: [
        if (error != null) ErrorBanner(error!),
        Form(
          key: formKey,
          child: AutofillGroup(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextFormField(
                  key: const Key('email'),
                  controller: _email,
                  decoration: const InputDecoration(labelText: 'Email'),
                  keyboardType: TextInputType.emailAddress,
                  autofillHints: const [AutofillHints.email],
                  validator: emailField,
                ),
                gap,
                TextFormField(
                  key: const Key('password'),
                  controller: _password,
                  decoration: const InputDecoration(labelText: 'Password'),
                  obscureText: true,
                  autofillHints: const [AutofillHints.password],
                  validator: requiredField,
                ),
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const ForgotPasswordScreen(),
                      ),
                    ),
                    child: const Text('Forgot password?'),
                  ),
                ),
                gap,
                FilledButton(
                  key: const Key('sign-in'),
                  onPressed: busy
                      ? null
                      : () => submit(() async {
                          final result = await ref
                              .read(authControllerProvider.notifier)
                              .signIn(_email.text.trim(), _password.text);
                          if (!context.mounted) return;
                          if (result is TwoFactorRequired) {
                            await Navigator.of(context).push(
                              MaterialPageRoute<void>(
                                builder: (_) => TwoFactorScreen(
                                  challenge: result.challenge,
                                ),
                              ),
                            );
                          } else {
                            Navigator.of(context)
                                .popUntil((route) => route.isFirst);
                          }
                        }),
                  child: Text(busy ? 'Signing in…' : 'Sign in'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class SignUpScreen extends ConsumerStatefulWidget {
  const SignUpScreen({super.key});

  @override
  ConsumerState<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends ConsumerState<SignUpScreen>
    with _Submitting<SignUpScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _invite = TextEditingController();

  @override
  void dispose() {
    for (final c in [_name, _email, _password, _invite]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FormPage(
      title: 'Create your account',
      subtitle: 'Your data stays private to your account.',
      children: [
        if (error != null) ErrorBanner(error!),
        Form(
          key: formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextFormField(
                key: const Key('name'),
                controller: _name,
                decoration: const InputDecoration(labelText: 'Your name'),
                autofillHints: const [AutofillHints.name],
                validator: requiredField,
              ),
              gap,
              TextFormField(
                key: const Key('email'),
                controller: _email,
                decoration: const InputDecoration(labelText: 'Email'),
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                validator: emailField,
              ),
              gap,
              TextFormField(
                key: const Key('password'),
                controller: _password,
                decoration: const InputDecoration(
                  labelText: 'Password',
                  helperText:
                      'At least 10 characters. A short phrase works well.',
                ),
                obscureText: true,
                autofillHints: const [AutofillHints.newPassword],
                validator: newPasswordField,
              ),
              gap,
              TextFormField(
                key: const Key('confirm'),
                decoration: const InputDecoration(
                  labelText: 'Confirm password',
                ),
                obscureText: true,
                validator: (v) =>
                    v == _password.text ? null : "The passwords don't match",
              ),
              gap,
              TextFormField(
                key: const Key('invite'),
                controller: _invite,
                decoration: const InputDecoration(
                  labelText: 'Invitation code (if you have one)',
                ),
                textCapitalization: TextCapitalization.characters,
              ),
              gap,
              FilledButton(
                key: const Key('sign-up'),
                onPressed: busy
                    ? null
                    : () => submit(() async {
                        final email = _email.text.trim();
                        await ref
                            .read(sarvixApiProvider)
                            .signUp(
                              name: _name.text.trim(),
                              email: email,
                              password: _password.text,
                              inviteCode: _invite.text.trim().isEmpty
                                  ? null
                                  : _invite.text.trim(),
                            );
                        if (!context.mounted) return;
                        await Navigator.of(context).pushReplacement(
                          MaterialPageRoute<void>(
                            builder: (_) => CheckEmailScreen(email: email),
                          ),
                        );
                      }),
                child: Text(busy ? 'Creating account…' : 'Create account'),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class CheckEmailScreen extends ConsumerStatefulWidget {
  const CheckEmailScreen({super.key, required this.email});
  final String email;

  @override
  ConsumerState<CheckEmailScreen> createState() => _CheckEmailScreenState();
}

class _CheckEmailScreenState extends ConsumerState<CheckEmailScreen> {
  String? _status;

  @override
  Widget build(BuildContext context) {
    return FormPage(
      title: 'Check your email',
      subtitle:
          'We sent a confirmation link to ${widget.email}. Open it, then come '
          'back and sign in. The link expires in 1 hour.',
      children: [
        if (_status != null) ...[Text(_status!), gap],
        FilledButton(
          onPressed: () => Navigator.of(context).pushReplacement(
            MaterialPageRoute<void>(builder: (_) => const SignInScreen()),
          ),
          child: const Text('I have confirmed, sign in'),
        ),
        const SizedBox(height: SarvixSpacing.md),
        OutlinedButton(
          onPressed: () async {
            try {
              await ref
                  .read(sarvixApiProvider)
                  .resendVerification(widget.email);
              if (mounted) {
                setState(() => _status = 'A new link is on its way.');
              }
            } on Object catch (e) {
              if (mounted) setState(() => _status = friendlyError(e));
            }
          },
          child: const Text('Send the link again'),
        ),
      ],
    );
  }
}

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen>
    with _Submitting<ForgotPasswordScreen> {
  final _email = TextEditingController();
  String? _sentTo;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FormPage(
      title: 'Reset your password',
      subtitle: 'Enter your account email and we will send you a reset link.',
      children: [
        if (_sentTo != null)
          Text(
            'If an account exists for $_sentTo, a reset link is on its way. '
            'It expires in 1 hour.',
            key: const Key('reset-sent'),
          )
        else ...[
          if (error != null) ErrorBanner(error!),
          Form(
            key: formKey,
            child: TextFormField(
              key: const Key('email'),
              controller: _email,
              decoration: const InputDecoration(labelText: 'Email'),
              keyboardType: TextInputType.emailAddress,
              validator: emailField,
            ),
          ),
          gap,
          FilledButton(
            onPressed: busy
                ? null
                : () => submit(() async {
                    final email = _email.text.trim();
                    await ref
                        .read(sarvixApiProvider)
                        .requestPasswordReset(email);
                    if (mounted) setState(() => _sentTo = email);
                  }),
            child: const Text('Send reset link'),
          ),
        ],
      ],
    );
  }
}

class TwoFactorScreen extends ConsumerStatefulWidget {
  const TwoFactorScreen({super.key, required this.challenge});
  final String challenge;

  @override
  ConsumerState<TwoFactorScreen> createState() => _TwoFactorScreenState();
}

class _TwoFactorScreenState extends ConsumerState<TwoFactorScreen>
    with _Submitting<TwoFactorScreen> {
  final _code = TextEditingController();
  bool _backup = false;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FormPage(
      title: 'Two-step verification',
      subtitle: _backup
          ? 'Enter one of your backup codes.'
          : 'Enter the 6-digit code from your authenticator app.',
      children: [
        if (error != null) ErrorBanner(error!),
        Form(
          key: formKey,
          child: TextFormField(
            key: const Key('code'),
            controller: _code,
            decoration: InputDecoration(
              labelText: _backup ? 'Backup code' : '6-digit code',
            ),
            keyboardType: _backup ? TextInputType.text : TextInputType.number,
            autofillHints: const [AutofillHints.oneTimeCode],
            validator: (v) {
              if (requiredField(v) != null) return 'Required';
              if (!_backup && !RegExp(r'^\d{6}$').hasMatch(v!.trim())) {
                return 'Enter the 6 digits';
              }
              return null;
            },
          ),
        ),
        gap,
        FilledButton(
          key: const Key('verify'),
          onPressed: busy
              ? null
              : () => submit(() async {
                  await ref
                      .read(authControllerProvider.notifier)
                      .completeTwoFactor(
                        widget.challenge,
                        _code.text,
                        backupCode: _backup,
                      );
                  if (context.mounted) {
                    Navigator.of(context).popUntil((route) => route.isFirst);
                  }
                }),
          child: const Text('Verify'),
        ),
        TextButton(
          onPressed: () => setState(() {
            _backup = !_backup;
            _code.clear();
          }),
          child: Text(
            _backup ? 'Use authenticator code' : 'Use a backup code instead',
          ),
        ),
      ],
    );
  }
}
