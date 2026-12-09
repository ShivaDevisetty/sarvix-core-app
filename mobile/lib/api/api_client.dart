import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../app/config.dart';
import 'health.dart';
import 'models.dart';
import 'token_store.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.message, {this.code});
  final int statusCode;
  final String message;

  /// Machine-readable code, e.g. `INVALID_EMAIL_OR_PASSWORD`,
  /// `onboarding_incomplete`.
  final String? code;

  @override
  String toString() => 'ApiException($statusCode, $code): $message';
}

/// Result of a password sign-in.
sealed class SignInResult {
  const SignInResult();
}

class SignedIn extends SignInResult {
  const SignedIn();
}

/// The account has two-step verification on. [challenge] is the cookie the
/// server issued; it must be sent back with the code.
class TwoFactorRequired extends SignInResult {
  const TwoFactorRequired(this.challenge);
  final String challenge;
}

/// Client for the Sarvix API (contract/openapi.json) and the Better Auth
/// endpoints under /api/auth. The session token is sent as a bearer token.
class SarvixApi {
  SarvixApi({required this.baseUrl, required this.tokens, http.Client? client})
    : _client = client ?? http.Client();

  final String baseUrl;
  final TokenStore tokens;
  final http.Client _client;

  static const _timeout = Duration(seconds: 15);

  Future<bool> get hasSession async => (await tokens.read()) != null;

  Future<http.Response> _send(
    String method,
    String path, {
    Object? body,
    Map<String, String> headers = const {},
    bool authenticated = true,
  }) async {
    final request = http.Request(method, Uri.parse('$baseUrl$path'));
    request.headers.addAll({'accept': 'application/json', ...headers});
    if (authenticated) {
      final token = await tokens.read();
      if (token != null) request.headers['authorization'] = 'Bearer $token';
    }
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final streamed = await _client.send(request).timeout(_timeout);
    return http.Response.fromStream(streamed);
  }

  static Map<String, Object?> _json(http.Response response) {
    if (response.body.isEmpty) return const {};
    final decoded = jsonDecode(response.body);
    return decoded is Map<String, Object?> ? decoded : const {};
  }

  /// Throws [ApiException] for any non-2xx response. Understands both the
  /// API error shape (`{error: {code, message}}`) and Better Auth's
  /// (`{code, message}`).
  static Map<String, Object?> _check(http.Response response) {
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return _json(response);
    }
    Map<String, Object?> body = const {};
    try {
      body = _json(response);
    } on FormatException {
      // non-JSON error page
    }
    final nested = body['error'];
    final error = nested is Map<String, Object?> ? nested : body;
    throw ApiException(
      response.statusCode,
      (error['message'] as String?) ?? 'Request failed',
      code: error['code'] as String?,
    );
  }

  Future<void> _storeToken(http.Response response) async {
    final token = response.headers['set-auth-token'];
    if (token == null || token.isEmpty) {
      throw ApiException(response.statusCode, 'No session token returned');
    }
    await tokens.write(token);
  }

  // --- System ---------------------------------------------------------------

  Future<HealthResponse> getHealth() async {
    final response = await _send('GET', '/api/v1/health', authenticated: false);
    return HealthResponse.fromJson(_check(response));
  }

  // --- Authentication -------------------------------------------------------

  /// Creates an account. The user must confirm their email before signing in.
  Future<void> signUp({
    required String name,
    required String email,
    required String password,
    String? inviteCode,
  }) async {
    final response = await _send(
      'POST',
      '/api/auth/sign-up/email',
      authenticated: false,
      body: {
        'name': name,
        'email': email,
        'password': password,
        'inviteCode': ?inviteCode,
      },
    );
    _check(response);
  }

  Future<SignInResult> signIn({
    required String email,
    required String password,
  }) async {
    final response = await _send(
      'POST',
      '/api/auth/sign-in/email',
      authenticated: false,
      body: {'email': email, 'password': password},
    );
    final body = _check(response);
    if (body['twoFactorRedirect'] == true) {
      return TwoFactorRequired(_cookiesFrom(response));
    }
    await _storeToken(response);
    return const SignedIn();
  }

  /// Completes a two-step sign-in with an authenticator or backup code.
  Future<void> verifyTwoFactor({
    required String challenge,
    required String code,
    bool backupCode = false,
  }) async {
    final response = await _send(
      'POST',
      backupCode
          ? '/api/auth/two-factor/verify-backup-code'
          : '/api/auth/two-factor/verify-totp',
      authenticated: false,
      headers: {'cookie': challenge},
      body: {'code': code.trim()},
    );
    _check(response);
    await _storeToken(response);
  }

  Future<void> requestPasswordReset(String email) async {
    final response = await _send(
      'POST',
      '/api/auth/request-password-reset',
      authenticated: false,
      // The emailed link opens the web reset page.
      body: {'email': email, 'redirectTo': '/auth/reset-password'},
    );
    _check(response);
  }

  Future<void> resendVerification(String email) async {
    final response = await _send(
      'POST',
      '/api/auth/send-verification-email',
      authenticated: false,
      body: {'email': email, 'callbackURL': '/onboarding'},
    );
    _check(response);
  }

  /// Ends the session on the server and forgets the token locally. The local
  /// token is removed even when the server cannot be reached.
  Future<void> signOut() async {
    try {
      await _send('POST', '/api/auth/sign-out', body: const {});
    } on Object {
      // offline: the token is still discarded below
    } finally {
      await tokens.delete();
    }
  }

  Future<void> clearSession() => tokens.delete();

  // --- Account and settings -------------------------------------------------

  Future<Me> getMe() async =>
      Me.fromJson(_check(await _send('GET', '/api/v1/me')));

  Future<Settings> updateSettings(
    Settings settings, {
    String? displayName,
    bool completeOnboarding = false,
  }) async {
    final response = await _send(
      'PATCH',
      '/api/v1/me/settings',
      body: {
        ...settings.toUpdateJson(),
        'displayName': ?displayName,
        if (completeOnboarding) 'completeOnboarding': true,
      },
    );
    return Settings.fromJson(_check(response));
  }

  Future<List<Region>> getRegions() async {
    final body = _check(
      await _send('GET', '/api/v1/regions', authenticated: false),
    );
    return (body['regions']! as List<Object?>)
        .map((r) => Region.fromJson(r! as Map<String, Object?>))
        .toList();
  }

  // --- Generic calls for the productivity modules ---------------------------

  /// Authenticated JSON call; returns the decoded body (empty for 204).
  /// Throws [ApiException] for non-2xx responses.
  Future<Map<String, Object?>> call(
    String method,
    String path, {
    Object? body,
  }) async => _check(await _send(method, path, body: body));

  /// Authenticated call returning the raw response (for file bytes), with
  /// non-2xx statuses turned into [ApiException].
  Future<http.Response> raw(
    String method,
    String path, {
    Map<String, String> headers = const {},
  }) async {
    final response = await _send(method, path, headers: headers);
    if (response.statusCode >= 300) _check(response);
    return response;
  }

  /// The headers an image widget needs to load an authenticated URL.
  Future<Map<String, String>> authHeaders() async {
    final token = await tokens.read();
    return {if (token != null) 'authorization': 'Bearer $token'};
  }

  /// PUTs one upload chunk to a provider's upload URL. Deliberately sends no
  /// Authorization header: the URL itself is the credential, and the Sarvix
  /// session token must never reach Google or Microsoft.
  Future<http.Response> putChunk(
    String url,
    List<int> bytes,
    Map<String, String> headers,
  ) async {
    final request = http.Request('PUT', Uri.parse(url))
      ..headers.addAll(headers)
      ..bodyBytes = bytes;
    final streamed = await _client
        .send(request)
        .timeout(const Duration(minutes: 2));
    return http.Response.fromStream(streamed);
  }

  /// `name=value; name2=value2` from a response's Set-Cookie header(s).
  static String _cookiesFrom(http.Response response) {
    final raw = response.headers['set-cookie'] ?? '';
    // package:http joins multiple Set-Cookie headers with commas; cookie
    // attributes (e.g. Expires) can contain commas too, so split only where
    // a new `name=` pair starts.
    return raw
        .split(RegExp(r',(?=\s*[^;,=\s]+=)'))
        .map((c) => c.split(';').first.trim())
        .where((c) => c.contains('='))
        .join('; ');
  }
}

final tokenStoreProvider = Provider<TokenStore>((ref) => SecureTokenStore());

final sarvixApiProvider = Provider<SarvixApi>(
  (ref) => SarvixApi(
    baseUrl: AppConfig.apiBaseUrl,
    tokens: ref.watch(tokenStoreProvider),
  ),
);

final healthProvider = FutureProvider<HealthResponse>(
  (ref) => ref.watch(sarvixApiProvider).getHealth(),
);

final regionsProvider = FutureProvider<List<Region>>(
  (ref) => ref.watch(sarvixApiProvider).getRegions(),
);
