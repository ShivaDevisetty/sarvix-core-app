import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

/// Sarvix Core logo from the V3.2 brand kit: symbol and wordmark.
class SarvixLogo extends StatelessWidget {
  const SarvixLogo({super.key, this.size = 48});

  /// Height of the symbol; the wordmark scales with it.
  final double size;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Semantics(
      label: 'Sarvix Core',
      image: true,
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Image.asset('assets/brand/mark.png', width: size, height: size),
          SizedBox(width: size * 0.25),
          SvgPicture.asset(
            'assets/brand/wordmark-${dark ? 'dark' : 'light'}.svg',
            height: size * 0.66,
          ),
        ],
      ),
    );
  }
}
