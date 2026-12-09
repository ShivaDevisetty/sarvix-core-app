/// Mirrors `HealthResponse` in contract/openapi.json.
///
/// Hand-written for Phase 0; replaced by the generated client once the
/// OpenAPI generator is wired into CI (docs/adr/0005).
class HealthResponse {
  const HealthResponse({
    required this.status,
    required this.version,
    required this.time,
    required this.database,
  });

  final String status;
  final String version;
  final DateTime time;
  final String database;

  factory HealthResponse.fromJson(Map<String, Object?> json) {
    return HealthResponse(
      status: json['status']! as String,
      version: json['version']! as String,
      time: DateTime.parse(json['time']! as String),
      database: json['database']! as String,
    );
  }
}
