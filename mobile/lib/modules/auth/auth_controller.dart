import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/api_client.dart';
import '../../api/models.dart';

/// Signed-in account, or null when signed out.
///
/// On launch, a stored token is checked against the server; a rejected token
/// (expired or revoked elsewhere) is discarded.
class AuthController extends AsyncNotifier<Me?> {
  SarvixApi get _api => ref.read(sarvixApiProvider);

  @override
  Future<Me?> build() async {
    if (!await _api.hasSession) return null;
    try {
      return await _api.getMe();
    } on ApiException catch (e) {
      if (e.statusCode == 401) {
        await _api.clearSession();
        return null;
      }
      rethrow;
    }
  }

  /// Returns a [TwoFactorRequired] challenge when a code is still needed.
  Future<SignInResult> signIn(String email, String password) async {
    final result = await _api.signIn(email: email, password: password);
    if (result is SignedIn) await refresh();
    return result;
  }

  Future<void> completeTwoFactor(
    String challenge,
    String code, {
    bool backupCode = false,
  }) async {
    await _api.verifyTwoFactor(
      challenge: challenge,
      code: code,
      backupCode: backupCode,
    );
    await refresh();
  }

  Future<void> refresh() async {
    state = AsyncData(await _api.getMe());
  }

  Future<void> saveSettings(
    Settings settings, {
    String? displayName,
    bool completeOnboarding = false,
  }) async {
    await _api.updateSettings(
      settings,
      displayName: displayName,
      completeOnboarding: completeOnboarding,
    );
    await refresh();
  }

  Future<void> signOut() async {
    await _api.signOut();
    state = const AsyncData(null);
  }
}

final authControllerProvider = AsyncNotifierProvider<AuthController, Me?>(
  AuthController.new,
);

/// Plain-language messages for server error codes.
String friendlyError(Object error) {
  if (error is! ApiException) {
    return "Couldn't reach Sarvix. Check your connection and try again.";
  }
  if (error.statusCode == 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  return switch (error.code) {
    'INVALID_EMAIL_OR_PASSWORD' =>
      "That email and password don't match an account.",
    'EMAIL_NOT_VERIFIED' =>
      "Confirm your email first. We've sent you a new link.",
    'PASSWORD_TOO_SHORT' => 'Use at least 10 characters.',
    'PASSWORD_COMPROMISED' =>
      'This password has appeared in a data breach. Choose a different one.',
    'INVITATION_REQUIRED' =>
      'A valid invitation code is required to create an account.',
    'REGISTRATION_CLOSED' => 'Registration is currently closed.',
    'INVALID_CODE' || 'INVALID_BACKUP_CODE' => 'That code is not correct.',
    'INVALID_TWO_FACTOR_COOKIE' =>
      'Your sign-in attempt expired. Sign in again.',
    _ => error.message,
  };
}
