import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/modules/cashflow/shared.dart';
import 'package:sarvix_core/modules/travel/world_map.dart';
import 'package:sarvix_core/theme/app_theme.dart';

double contrast(Color a, Color b) {
  final (x, y) = (a.computeLuminance(), b.computeLuminance());
  return ((x > y ? x : y) + 0.05) / ((x > y ? y : x) + 0.05);
}

void main() {
  for (final (name, theme) in [
    ('light', SarvixTheme.light()),
    ('dark', SarvixTheme.dark()),
  ]) {
    final c = theme.colorScheme;

    test('$name: text on tinted backgrounds is readable', () {
      for (final (on, under) in [
        (c.onPrimaryContainer, c.primaryContainer),
        (c.onSecondaryContainer, c.secondaryContainer),
        (c.onTertiaryContainer, c.tertiaryContainer),
        (c.onErrorContainer, c.errorContainer),
        (c.onSurfaceVariant, c.primaryContainer),
      ]) {
        expect(contrast(on, under), greaterThanOrEqualTo(4.5));
      }
    });

    test('$name: an empty progress bar does not look full', () {
      final track = theme.progressIndicatorTheme.linearTrackColor!;
      for (final fill in [c.primary, c.tertiary, c.error]) {
        expect(contrast(fill, track), greaterThanOrEqualTo(3));
      }
    });

    test('$name: countries stand out from the map background', () {
      final land = landColor(theme.brightness);
      expect(contrast(land, c.surfaceContainerLow), greaterThan(1.3));
    });
  }

  test('digits are grouped for the region', () {
    expect(groupDigits('829610', lakh: false), '829,610');
    expect(groupDigits('829610', lakh: true), '8,29,610');
    expect(groupDigits('123456789', lakh: true), '12,34,56,789');
    expect(groupDigits('1000', lakh: true), '1,000');
    expect(groupDigits('999', lakh: true), '999');
  });
}
