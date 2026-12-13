import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../theme/tokens.g.dart';
import '../../widgets/form_widgets.dart';
import 'generator.dart';
import 'item_screens.dart';
import 'strength.dart';

class GeneratorScreen extends ConsumerStatefulWidget {
  const GeneratorScreen({super.key});
  @override
  ConsumerState<GeneratorScreen> createState() => _GeneratorScreenState();
}

class _GeneratorScreenState extends ConsumerState<GeneratorScreen> {
  bool _phrase = false;
  PasswordOptions _o = const PasswordOptions();
  int _words = 6;
  late String _value = generatePassword(_o);

  void _again() {
    try {
      setState(
        () => _value = _phrase
            ? generatePassphrase(words: _words)
            : generatePassword(_o),
      );
    } on ArgumentError {
      setState(() => _value = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = estimateStrength(_value);
    return VaultPage(
      child: Scaffold(
        appBar: AppBar(title: const Text('Password generator')),
        body: ListView(
          padding: const EdgeInsets.all(SarvixSpacing.lg),
          children: [
            SegmentedButton<bool>(
              segments: const [
                ButtonSegment(value: false, label: Text('Password')),
                ButtonSegment(value: true, label: Text('Passphrase')),
              ],
              selected: {_phrase},
              onSelectionChanged: (v) {
                _phrase = v.first;
                _again();
              },
            ),
            gap,
            Card(
              child: Padding(
                padding: const EdgeInsets.all(SarvixSpacing.lg),
                child: SelectableText(
                  _value.isEmpty
                      ? 'Choose at least one kind of character'
                      : _value,
                  key: const Key('generated'),
                  style: const TextStyle(fontFamily: 'monospace', fontSize: 18),
                ),
              ),
            ),
            Text('${s.label} · about ${s.bits.round()} bits'),
            gap,
            Row(
              children: [
                FilledButton.icon(
                  icon: const Icon(Icons.refresh),
                  label: const Text('New'),
                  onPressed: _again,
                ),
                const SizedBox(width: SarvixSpacing.sm),
                OutlinedButton.icon(
                  icon: const Icon(Icons.copy),
                  label: const Text('Copy'),
                  onPressed: _value.isEmpty
                      ? null
                      : () => copyAndTell(context, ref, _value, 'Password'),
                ),
              ],
            ),
            gap,
            if (_phrase) ...[
              Text('$_words words'),
              Slider(
                value: _words.toDouble(),
                min: 4,
                max: 12,
                divisions: 8,
                onChanged: (v) {
                  _words = v.round();
                  _again();
                },
              ),
            ] else ...[
              Text('${_o.length} characters'),
              Slider(
                value: _o.length.toDouble(),
                min: 8,
                max: 64,
                divisions: 56,
                onChanged: (v) {
                  _o = _o.copyWith(length: v.round());
                  _again();
                },
              ),
              for (final (label, value, set) in [
                (
                  'Lower-case letters',
                  _o.lower,
                  (bool v) => _o.copyWith(lower: v),
                ),
                (
                  'Capital letters',
                  _o.upper,
                  (bool v) => _o.copyWith(upper: v),
                ),
                ('Digits', _o.digits, (bool v) => _o.copyWith(digits: v)),
                ('Symbols', _o.symbols, (bool v) => _o.copyWith(symbols: v)),
                (
                  'Avoid look-alikes (l, 1, O, 0)',
                  _o.avoidAmbiguous,
                  (bool v) => _o.copyWith(avoidAmbiguous: v),
                ),
              ])
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(label),
                  value: value,
                  onChanged: (v) {
                    _o = set(v);
                    _again();
                  },
                ),
            ],
          ],
        ),
      ),
    );
  }
}
