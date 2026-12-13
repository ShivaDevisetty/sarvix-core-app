import 'package:material_ui/material_ui.dart';

import 'tokens.g.dart';

/// Builds Material themes from the shared design tokens (design/tokens.json).
class SarvixTheme {
  const SarvixTheme._();

  static ThemeData light() => _build(
    brightness: Brightness.light,
    background: SarvixLightColors.background,
    surface: SarvixLightColors.surface,
    text: SarvixLightColors.text,
    muted: SarvixLightColors.textMuted,
    primary: SarvixLightColors.primary,
    onPrimary: SarvixLightColors.onPrimary,
    danger: SarvixLightColors.danger,
    border: SarvixLightColors.border,
  );

  static ThemeData dark() => _build(
    brightness: Brightness.dark,
    background: SarvixDarkColors.background,
    surface: SarvixDarkColors.surface,
    text: SarvixDarkColors.text,
    muted: SarvixDarkColors.textMuted,
    primary: SarvixDarkColors.primary,
    onPrimary: SarvixDarkColors.onPrimary,
    danger: SarvixDarkColors.danger,
    border: SarvixDarkColors.border,
  );

  static ThemeData _build({
    required Brightness brightness,
    required Color background,
    required Color surface,
    required Color text,
    required Color muted,
    required Color primary,
    required Color onPrimary,
    required Color danger,
    required Color border,
  }) {
    final scheme = ColorScheme(
      brightness: brightness,
      primary: primary,
      onPrimary: onPrimary,
      secondary: primary,
      onSecondary: onPrimary,
      error: danger,
      onError: onPrimary,
      surface: surface,
      onSurface: text,
      onSurfaceVariant: muted,
      outline: border,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: background,
      fontFamily: SarvixFonts.family,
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
