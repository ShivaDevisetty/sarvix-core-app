import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../app/config.dart';
import 'health.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.message);
  final int statusCode;
  final String message;

  @override
  String toString() => 'ApiException($statusCode): $message';
}

/// Thin client for the Sarvix API (contract/openapi.json).
class SarvixApi {
  SarvixApi({required this.baseUrl, http.Client? client})
    : _client = client ?? http.Client();

  final String baseUrl;
  final http.Client _client;

  Future<HealthResponse> getHealth() async {
    final response = await _client
        .get(Uri.parse('$baseUrl/api/v1/health'))
        .timeout(const Duration(seconds: 10));
    if (response.statusCode != 200) {
      throw ApiException(response.statusCode, response.body);
    }
    final body = jsonDecode(response.body) as Map<String, Object?>;
    return HealthResponse.fromJson(body);
  }
}

final sarvixApiProvider = Provider<SarvixApi>(
  (ref) => SarvixApi(baseUrl: AppConfig.apiBaseUrl),
);

final healthProvider = FutureProvider<HealthResponse>(
  (ref) => ref.watch(sarvixApiProvider).getHealth(),
);
