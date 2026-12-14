import 'dart:convert';
import 'dart:io' show Platform;

import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/life.dart';
import '../../theme/tokens.g.dart';
import 'logic.dart';

/// One country of the built-in Natural Earth 110m map (public domain), already
/// projected into the 1000 × 520 frame used by [project].
class CountryShape {
  CountryShape(this.id, this.name, this.path, this.bounds);
  final String id;
  final String name;
  final Path path;
  final Rect bounds;
}

/// Parses the M/L/Z paths of world-110m.json.
Path parseMapPath(String d) {
  final path = Path();
  final re = RegExp(r'([MLZ])([^MLZ]*)');
  for (final m in re.allMatches(d)) {
    final nums = m[2]!
        .trim()
        .split(RegExp(r'[\s,]+'))
        .where((s) => s.isNotEmpty)
        .map(double.parse)
        .toList();
    switch (m[1]) {
      case 'M':
        path.moveTo(nums[0], nums[1]);
        for (var i = 2; i + 1 < nums.length; i += 2) {
          path.lineTo(nums[i], nums[i + 1]);
        }
      case 'L':
        for (var i = 0; i + 1 < nums.length; i += 2) {
          path.lineTo(nums[i], nums[i + 1]);
        }
      case 'Z':
        path.close();
    }
  }
  return path;
}

final worldShapesProvider = FutureProvider<List<CountryShape>>((ref) async {
  final raw = jsonDecode(
    utf8.decode(
      (await rootBundle.load('assets/world-110m.json')).buffer.asUint8List(),
    ),
  ) as Json;
  return [
    for (final c in jsonList(raw['countries']))
      () {
        final box = (c['box']! as List<Object?>).cast<num>();
        return CountryShape(
          c['id']! as String,
          c['name']! as String,
          parseMapPath(c['d']! as String),
          Rect.fromLTRB(
            box[0].toDouble(),
            box[1].toDouble(),
            box[2].toDouble(),
            box[3].toDouble(),
          ),
        );
      }(),
  ];
});

/// Country names by ISO code, from the map data.
final countryNamesProvider = FutureProvider<Map<String, String>>((ref) async {
  final shapes = await ref.watch(worldShapesProvider.future);
  final names = {for (final s in shapes) s.id: s.name};
  return Map.fromEntries(
    names.entries.toList()..sort((a, b) => a.value.compareTo(b.value)),
  );
});

/// The device position, asked for only when the person taps "Recenter on me".
/// It is never stored or sent anywhere (docs/adr/0016).
typedef Locator = Future<(double, double)?> Function();

final locatorProvider = Provider<Locator>((ref) => _deviceLocation);

Future<(double, double)?> _deviceLocation() async {
  if (!(Platform.isAndroid || Platform.isIOS)) return null;
  if (!await Geolocator.isLocationServiceEnabled()) return null;
  var permission = await Geolocator.checkPermission();
  if (permission == LocationPermission.denied) {
    permission = await Geolocator.requestPermission();
  }
  if (permission == LocationPermission.denied ||
      permission == LocationPermission.deniedForever) {
    return null;
  }
  final p = await Geolocator.getCurrentPosition(
    locationSettings: const LocationSettings(accuracy: LocationAccuracy.low),
  );
  return (p.latitude, p.longitude);
}

/// Place status colours, validated for colour-vision deficiency in both modes.
/// Status always also shows in the legend and the list view.
/// Countries without a place, as --map-land in web/src/app/globals.css.
Color landColor(Brightness b) =>
    b == Brightness.dark ? const Color(0xFF2B384F) : const Color(0xFFD5DCE6);

Color statusColor(String status, Brightness b) {
  final dark = b == Brightness.dark;
  return switch (status) {
    'visited' => dark ? const Color(0xFF338CED) : const Color(0xFF257DE0),
    'planned' => dark ? const Color(0xFFE76624) : const Color(0xFFF47230),
    _ => dark ? const Color(0xFF00A888) : const Color(0xFF00B894),
  };
}

const statusLabels = {
  'visited': 'Visited',
  'planned': 'Planned',
  'wishlist': 'Wishlist',
};

/// The interface a map view offers, so Google Maps can replace the built-in
/// map later without changing the Travel screens (docs/adr/0016).
abstract interface class MapViewApi {
  void fitAll();
  void reset();
}

/// Built-in world map: countries coloured by status, pins for cities and
/// points, pinch and drag to zoom and pan. Tap a country to add or open it.
class WorldMap extends ConsumerStatefulWidget {
  const WorldMap({
    super.key,
    required this.places,
    required this.onSelectCountry,
    required this.onSelectPlace,
    this.fullScreen = false,
  });

  final List<Json> places;
  final ValueChanged<String> onSelectCountry;
  final ValueChanged<Json> onSelectPlace;
  final bool fullScreen;

  @override
  ConsumerState<WorldMap> createState() => _WorldMapState();
}

class _WorldMapState extends ConsumerState<WorldMap> implements MapViewApi {
  final _controller = TransformationController();
  Size _viewport = Size.zero;
  (double, double)? _me;
  String? _note;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  double get _fit => _viewport.width / mapWidth;

  void _show(Rect r) {
    if (_viewport.isEmpty) return;
    final base = _fit;
    final k =
        (0.8 *
                [
                  _viewport.width / (r.width * base),
                  _viewport.height / (r.height * base),
                ].reduce((a, b) => a < b ? a : b))
            .clamp(1.0, 40.0);
    final c = r.center * base;
    final tx = _viewport.width / 2 - c.dx * k;
    final ty = _viewport.height / 2 - c.dy * k;
    _controller.value = Matrix4.identity()
      ..translateByDouble(tx, ty, 0, 1)
      ..scaleByDouble(k, k, 1, 1);
  }

  @override
  void fitAll() {
    final shapes = ref.read(worldShapesProvider).value ?? const [];
    Rect? box;
    for (final p in widget.places) {
      final r = _placeRect(p, shapes);
      if (r == null) continue;
      box = box == null ? r : box.expandToInclude(r);
    }
    if (box == null) return reset();
    _show(box.inflate(10));
  }

  Rect? _placeRect(Json p, List<CountryShape> shapes) {
    if (p['lat'] case final num lat) {
      final (x, y) = project(lat, p['lng']! as num);
      return Rect.fromCenter(center: Offset(x, y), width: 20, height: 20);
    }
    return shapes.where((s) => s.id == p['country']).firstOrNull?.bounds;
  }

  @override
  void reset() => _controller.value = Matrix4.identity();

  Future<void> _recenter() async {
    final pos = await ref.read(locatorProvider)();
    if (!mounted) return;
    if (pos == null) {
      setState(() => _note = 'Location is off or not allowed.');
      return;
    }
    final (x, y) = project(pos.$1, pos.$2);
    setState(() {
      _me = (x, y);
      _note = null;
    });
    _show(Rect.fromCenter(center: Offset(x, y), width: 120, height: 80));
  }

  void _tap(TapUpDetails d, List<CountryShape> shapes) {
    final p = d.localPosition / _fit;
    // Pins first: they sit on top of the countries.
    for (final place in widget.places.reversed) {
      if (place['lat'] case final num lat) {
        final (x, y) = project(lat, place['lng']! as num);
        final scale = _controller.value.getMaxScaleOnAxis();
        // Within 14 screen pixels of the pin, at any zoom.
        if ((Offset(x, y) - p).distance * _fit * scale < 14) {
          return widget.onSelectPlace(place);
        }
      }
    }
    for (final s in shapes) {
      if (s.bounds.contains(p) && s.path.contains(p)) {
        return widget.onSelectCountry(s.id);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final shapes = ref.watch(worldShapesProvider);
    final brightness = theme.brightness;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          spacing: SarvixSpacing.md,
          children: [
            for (final e in statusLabels.entries)
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.circle,
                    size: 12,
                    color: statusColor(e.key, brightness),
                  ),
                  const SizedBox(width: SarvixSpacing.xs),
                  Text(e.value),
                ],
              ),
          ],
        ),
        const SizedBox(height: SarvixSpacing.sm),
        Wrap(
          spacing: SarvixSpacing.xs,
          children: [
            IconButton(
              tooltip: 'Fit all',
              icon: const Icon(Icons.fit_screen_outlined),
              onPressed: fitAll,
            ),
            IconButton(
              tooltip: 'Reset',
              icon: const Icon(Icons.public),
              onPressed: reset,
            ),
            IconButton(
              key: const Key('map-recenter'),
              tooltip: 'Recenter on me',
              icon: const Icon(Icons.my_location),
              onPressed: _recenter,
            ),
            if (!widget.fullScreen)
              IconButton(
                tooltip: 'Full screen',
                icon: const Icon(Icons.fullscreen),
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => Scaffold(
                      appBar: AppBar(title: const Text('Map')),
                      body: Padding(
                        padding: const EdgeInsets.all(SarvixSpacing.md),
                        child: WorldMap(
                          places: widget.places,
                          onSelectCountry: widget.onSelectCountry,
                          onSelectPlace: widget.onSelectPlace,
                          fullScreen: true,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
        if (_note != null)
          Text(_note!, style: TextStyle(color: theme.colorScheme.error)),
        AspectRatio(
          aspectRatio: mapWidth / mapHeight,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(SarvixRadius.lg),
            child: ColoredBox(
              color: theme.colorScheme.surfaceContainerLow,
              child: LayoutBuilder(
                builder: (context, box) {
                  _viewport = box.biggest;
                  return switch (shapes) {
                    AsyncData(:final value) => InteractiveViewer(
                      transformationController: _controller,
                      maxScale: 40,
                      child: GestureDetector(
                        key: const Key('world-map'),
                        onTapUp: (d) => _tap(d, value),
                        child: ListenableBuilder(
                          listenable: _controller,
                          builder: (context, _) => CustomPaint(
                            size: box.biggest,
                            painter: _MapPainter(
                              shapes: value,
                              places: widget.places,
                              me: _me,
                              zoom: _controller.value.getMaxScaleOnAxis(),
                              land: landColor(brightness),
                              border: theme.colorScheme.surface,
                              brightness: brightness,
                            ),
                          ),
                        ),
                      ),
                    ),
                    AsyncError() => const Center(
                      child: Text("The map couldn't load."),
                    ),
                    _ => const Center(child: CircularProgressIndicator()),
                  };
                },
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _MapPainter extends CustomPainter {
  _MapPainter({
    required this.shapes,
    required this.places,
    required this.me,
    required this.zoom,
    required this.land,
    required this.border,
    required this.brightness,
  });

  final List<CountryShape> shapes;
  final List<Json> places;
  final (double, double)? me;
  final double zoom;
  final Color land;
  final Color border;
  final Brightness brightness;

  @override
  void paint(Canvas canvas, Size size) {
    final k = size.width / mapWidth;
    canvas.scale(k);
    // One screen pixel in map units, so borders and pins keep their size.
    final px = 1 / (k * zoom);
    // A country takes the strongest status among its places.
    const rank = {'visited': 3, 'planned': 2, 'wishlist': 1};
    final byCountry = <String, String>{};
    for (final p in places) {
      final c = p['country'] as String?;
      final s = p['status']! as String;
      if (c == null) continue;
      if ((rank[s] ?? 0) > (rank[byCountry[c]] ?? 0)) byCountry[c] = s;
    }
    final stroke = Paint()
      ..style = PaintingStyle.stroke
      ..color = border
      ..strokeWidth = 0.75 * px;
    for (final s in shapes) {
      final status = byCountry[s.id];
      canvas.drawPath(
        s.path,
        Paint()
          ..color = status == null ? land : statusColor(status, brightness),
      );
      canvas.drawPath(s.path, stroke);
    }
    for (final p in places) {
      if (p['lat'] case final num lat) {
        final (x, y) = project(lat, p['lng']! as num);
        final c = Offset(x, y);
        canvas.drawCircle(c, 7 * px, Paint()..color = border);
        canvas.drawCircle(
          c,
          5 * px,
          Paint()..color = statusColor(p['status']! as String, brightness),
        );
      }
    }
    if (me case (final x, final y)) {
      canvas.drawCircle(Offset(x, y), 8 * px, Paint()..color = border);
      canvas.drawCircle(
        Offset(x, y),
        6 * px,
        Paint()..color = const Color(0xFF1F2937),
      );
    }
  }

  @override
  bool shouldRepaint(_MapPainter old) =>
      old.places != places ||
      old.me != me ||
      old.zoom != zoom ||
      old.brightness != brightness ||
      old.shapes != shapes;
}
