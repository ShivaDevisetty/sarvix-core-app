import 'package:material_ui/material_ui.dart';

import 'tokens.g.dart';

/// Builds Material themes from the shared design tokens (design/tokens.json).
class SarvixTheme {
  const SarvixTheme._();

  /// Metropolis has no currency signs beyond the basics, such as the rupee.
  static const currencyFont = 'InterCurrency';

  /// [style] with Inter's even-width digits, for amounts that line up.
  static TextStyle figures(TextStyle? style) =>
      (style ?? const TextStyle()).copyWith(
        fontFamily: 'InterFigures',
        fontFamilyFallback: const [currencyFont],
        fontFeatures: const [FontFeature.tabularFigures()],
      );

  static ThemeData light() => _build(
    brightness: Brightness.light,
    background: SarvixLightColors.background,
    surface: SarvixLightColors.surface,
    raised: SarvixLightColors.surfaceRaised,
    text: SarvixLightColors.text,
    muted: SarvixLightColors.textMuted,
    primary: SarvixLightColors.primary,
    onPrimary: SarvixLightColors.onPrimary,
    danger: SarvixLightColors.danger,
    border: SarvixLightColors.border,
    borderStrong: SarvixLightColors.borderStrong,
    warning: SarvixLightColors.warning,
  );

  static ThemeData dark() => _build(
    brightness: Brightness.dark,
    background: SarvixDarkColors.background,
    surface: SarvixDarkColors.surface,
    raised: SarvixDarkColors.surfaceRaised,
    text: SarvixDarkColors.text,
    muted: SarvixDarkColors.textMuted,
    primary: SarvixDarkColors.primary,
    onPrimary: SarvixDarkColors.onPrimary,
    danger: SarvixDarkColors.danger,
    border: SarvixDarkColors.border,
    borderStrong: SarvixDarkColors.borderStrong,
    warning: SarvixDarkColors.warning,
  );

  static ThemeData _build({
    required Brightness brightness,
    required Color background,
    required Color surface,
    required Color raised,
    required Color text,
    required Color muted,
    required Color primary,
    required Color onPrimary,
    required Color danger,
    required Color border,
    required Color borderStrong,
    required Color warning,
  }) {
    // A quiet tint of [color], for selected, unread and warning backgrounds.
    Color tint(Color color) => Color.alphaBlend(
      color.withValues(alpha: brightness == Brightness.dark ? 0.2 : 0.08),
      surface,
    );
    // Every role is set: Material fills unset ones from primary, surface or
    // onSurface, which hides progress bars and draws hard black outlines.
    final scheme = ColorScheme(
      brightness: brightness,
      primary: primary,
      onPrimary: onPrimary,
      primaryContainer: tint(primary),
      onPrimaryContainer: text,
      secondary: primary,
      onSecondary: onPrimary,
      secondaryContainer: tint(primary),
      onSecondaryContainer: primary,
      tertiary: warning,
      onTertiary: onPrimary,
      tertiaryContainer: tint(warning),
      onTertiaryContainer: text,
      error: danger,
      onError: onPrimary,
      errorContainer: tint(danger),
      onErrorContainer: danger,
      surface: surface,
      onSurface: text,
      onSurfaceVariant: muted,
      surfaceDim: background,
      surfaceBright: surface,
      surfaceContainerLowest: surface,
      surfaceContainerLow: surface,
      surfaceContainer: surface,
      surfaceContainerHigh: surface,
      surfaceContainerHighest: raised,
      outline: borderStrong,
      outlineVariant: border,
      surfaceTint: Colors.transparent,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: background,
      fontFamily: SarvixFonts.family,
      fontFamilyFallback: const [currencyFont],
      progressIndicatorTheme: ProgressIndicatorThemeData(
        linearTrackColor: border,
      ),
      chipTheme: ChipThemeData(side: BorderSide(color: borderStrong)),
      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: primary,
        foregroundColor: onPrimary,
      ),
      cardTheme: CardThemeData(
        color: surface,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SarvixRadius.lg),
          side: BorderSide(color: border),
        ),
      ),
    );
  }
}
