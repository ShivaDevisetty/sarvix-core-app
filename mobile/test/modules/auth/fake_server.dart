import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// In-memory stand-in for the Sarvix API, matching the server's responses
/// closely enough to drive the app's flows in widget tests.
class FakeServer {
  FakeServer({this.twoFactor = false, this.onboarded = false});

  final bool twoFactor;
  bool onboarded;

  static const email = 'asha@example.test';
  static const password = 'correct horse battery';
  static const totp = '123456';
  static const challengeCookie = 'better-auth.two_factor=challenge-xyz';

  final validTokens = <String>{};
  final requests = <http.Request>[];
  int _issued = 0;

  String name = 'Asha Rao';
  Map<String, Object?> settings = {
    'country': null,
    'currency': null,
    'locale': 'en-IN',
    'timeZone': 'UTC',
    'dateFormat': 'DD/MM/YYYY',
    'timeFormat': '24h',
    'weekStart': 1,
    'theme': 'system',
  };

  String issueToken() {
    final token = 'token-${++_issued}';
    validTokens.add(token);
    return token;
  }

  late final client = MockClient((request) async {
    requests.add(request);
    final body = request.body.isEmpty
        ? const <String, Object?>{}
        : jsonDecode(request.body) as Map<String, Object?>;
    final bearer = request.headers['authorization']?.replaceFirst(
      'Bearer ',
      '',
    );
    final signedIn = bearer != null && validTokens.contains(bearer);

    http.Response json(
      Object? data, [
      int status = 200,
      Map<String, String>? h,
    ]) => http.Response(
      jsonEncode(data),
      status,
      headers: {'content-type': 'application/json', ...?h},
    );

    switch ((request.method, request.url.path)) {
      case ('POST', '/api/auth/sign-in/email'):
        if (body['email'] != email || body['password'] != password) {
          return json({
            'code': 'INVALID_EMAIL_OR_PASSWORD',
            'message': 'Invalid email or password',
          }, 401);
        }
        if (twoFactor) {
          return json(
            {'twoFactorRedirect': true},
            200,
            {
              // package:http joins multiple Set-Cookie headers with commas.
              'set-cookie':
                  '$challengeCookie; Path=/; HttpOnly; Expires=Wed, 09 Dec 2026 10:00:00 GMT, '
                  'better-auth.session_data=; Max-Age=0; Path=/',
            },
          );
        }
        return json({'redirect': false}, 200, {'set-auth-token': issueToken()});
      case ('POST', '/api/auth/two-factor/verify-totp'):
        if (!(request.headers['cookie'] ?? '').contains(challengeCookie)) {
          return json({
            'code': 'INVALID_TWO_FACTOR_COOKIE',
            'message': 'x',
          }, 401);
        }
        if (body['code'] != totp) {
          return json({'code': 'INVALID_CODE', 'message': 'Invalid code'}, 401);
        }
        return json({'token': 'x'}, 200, {'set-auth-token': issueToken()});
      case ('POST', '/api/auth/sign-up/email'):
        return json({'token': null});
      case ('POST', '/api/auth/request-password-reset'):
        return json({'status': true});
      case ('POST', '/api/auth/sign-out'):
        validTokens.remove(bearer);
        return json({'success': true});
      case ('GET', '/api/v1/regions'):
        return json({
          'regions': [
            {
              'country': 'IN',
              'name': 'India',
              'currency': 'INR',
              'locale': 'en-IN',
              'timeZone': 'Asia/Kolkata',
              'dateFormat': 'DD/MM/YYYY',
              'timeFormat': '12h',
              'weekStart': 1,
            },
            {
              'country': 'US',
              'name': 'United States',
              'currency': 'USD',
              'locale': 'en-US',
              'timeZone': 'America/New_York',
              'dateFormat': 'MM/DD/YYYY',
              'timeFormat': '12h',
              'weekStart': 0,
            },
          ],
        });
      case ('GET', '/api/v1/me'):
        if (!signedIn) {
          return json({
            'error': {'code': 'unauthenticated', 'message': 'Sign in'},
          }, 401);
        }
        return json(_me());
      case ('PATCH', '/api/v1/me/settings'):
        if (!signedIn) {
          return json({
            'error': {'code': 'unauthenticated', 'message': 'x'},
          }, 401);
        }
        final update = Map.of(body);
        if (update.remove('displayName') case final String n) name = n;
        if (update.remove('completeOnboarding') == true) {
          if (update['country'] == null) {
            return json({
              'error': {
                'code': 'onboarding_incomplete',
                'message': 'Choose a country',
              },
            }, 400);
          }
          onboarded = true;
        }
        settings.addAll(update);
        return json(_me()['settings']);
    }
    return json({'message': 'not found'}, 404);
  });

  Map<String, Object?> _me() => {
    'user': {
      'id': 'u1',
      'name': name,
      'email': email,
      'emailVerified': true,
      'twoFactorEnabled': twoFactor,
      'createdAt': '2026-12-09T00:00:00.000Z',
    },
    'settings': {...settings, 'onboardingCompleted': onboarded},
  };
}
