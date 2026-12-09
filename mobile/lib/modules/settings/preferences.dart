import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/api_client.dart';
import '../../api/models.dart';
import '../../theme/tokens.g.dart';
import '../../widgets/form_widgets.dart';
import '../auth/auth_controller.dart';

const _dateFormats = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];
const _weekDays = {0: 'Sunday', 1: 'Monday', 6: 'Saturday'};
const _themes = {'system': 'Match my device', 'light': 'Light', 'dark': 'Dark'};

/// Name, region, formats and theme. Used by onboarding and Settings.
class PreferencesForm extends ConsumerStatefulWidget {
  const PreferencesForm({
    super.key,
    required this.name,
    required this.settings,
    required this.submitLabel,
    this.completeOnboarding = false,
    this.onSaved,
  });

  final String name;
  final Settings settings;
  final String submitLabel;
  final bool completeOnboarding;
  final VoidCallback? onSaved;

  @override
  ConsumerState<PreferencesForm> createState() => _PreferencesFormState();
}

class _PreferencesFormState extends ConsumerState<PreferencesForm> {
  late final _name = TextEditingController(text: widget.name);
  late Settings _settings = widget.settings;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  void _chooseCountry(Region region) {
    setState(() {
      _settings = _settings.copyWith(
        country: region.country,
        currency: region.currency,
        locale: region.locale,
        timeZone: region.timeZone,
        dateFormat: region.dateFormat,
        timeFormat: region.timeFormat,
        weekStart: region.weekStart,
      );
    });
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      setState(() => _error = 'Enter your name');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(authControllerProvider.notifier)
          .saveSettings(
            _settings,
            displayName: _name.text.trim(),
            completeOnboarding: widget.completeOnboarding,
          );
      widget.onSaved?.call();
    } on Object catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final regions = ref.watch(regionsProvider);
    return regions.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Column(
        children: [
          ErrorBanner(friendlyError(e)),
          OutlinedButton(
            onPressed: () => ref.invalidate(regionsProvider),
            child: const Text('Try again'),
          ),
        ],
      ),
      data: (regions) {
        final currencies = {for (final r in regions) r.currency}.toList();
        final zones = {
          _settings.timeZone,
          for (final r in regions) r.timeZone,
        }.toList()..sort();
        final ready = _settings.country != null && _settings.currency != null;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_error != null) ErrorBanner(_error!),
            TextField(
              key: const Key('display-name'),
              controller: _name,
              decoration: const InputDecoration(labelText: 'Your name'),
            ),
            gap,
            DropdownButtonFormField<String>(
              key: const Key('country'),
              initialValue: _settings.country,
              decoration: const InputDecoration(
                labelText: 'Country',
                helperText:
                    'Fills in the usual formats; you can change any of them.',
              ),
              items: [
                for (final r in regions)
                  DropdownMenuItem(value: r.country, child: Text(r.name)),
              ],
              onChanged: (code) =>
                  _chooseCountry(regions.firstWhere((r) => r.country == code)),
            ),
            gap,
            DropdownButtonFormField<String>(
              key: ValueKey('currency-${_settings.currency}'),
              initialValue: _settings.currency,
              decoration: const InputDecoration(labelText: 'Main currency'),
              items: [
                for (final c in currencies)
                  DropdownMenuItem(value: c, child: Text(c)),
              ],
              onChanged: (c) =>
                  setState(() => _settings = _settings.copyWith(currency: c)),
            ),
            gap,
            DropdownButtonFormField<String>(
              key: ValueKey('tz-${_settings.timeZone}'),
              initialValue: _settings.timeZone,
              decoration: const InputDecoration(labelText: 'Time zone'),
              items: [
                for (final z in zones)
                  DropdownMenuItem(
                    value: z,
                    child: Text(z.replaceAll('_', ' ')),
                  ),
              ],
              onChanged: (z) =>
                  setState(() => _settings = _settings.copyWith(timeZone: z)),
            ),
            gap,
            DropdownButtonFormField<String>(
              key: ValueKey('date-${_settings.dateFormat}'),
              initialValue: _settings.dateFormat,
              decoration: const InputDecoration(labelText: 'Date format'),
              items: [
                for (final f in _dateFormats)
                  DropdownMenuItem(value: f, child: Text(f)),
              ],
              onChanged: (f) =>
                  setState(() => _settings = _settings.copyWith(dateFormat: f)),
            ),
            gap,
            DropdownButtonFormField<String>(
              key: ValueKey('time-${_settings.timeFormat}'),
              initialValue: _settings.timeFormat,
              decoration: const InputDecoration(labelText: 'Time format'),
              items: const [
                DropdownMenuItem(
                  value: '12h',
                  child: Text('12-hour (2:30 PM)'),
                ),
                DropdownMenuItem(value: '24h', child: Text('24-hour (14:30)')),
              ],
              onChanged: (f) =>
                  setState(() => _settings = _settings.copyWith(timeFormat: f)),
            ),
            gap,
            DropdownButtonFormField<int>(
              key: ValueKey('week-${_settings.weekStart}'),
              initialValue: _settings.weekStart,
              decoration: const InputDecoration(labelText: 'Week starts on'),
              items: [
                for (final e in _weekDays.entries)
                  DropdownMenuItem(value: e.key, child: Text(e.value)),
              ],
              onChanged: (d) =>
                  setState(() => _settings = _settings.copyWith(weekStart: d)),
            ),
            gap,
            DropdownButtonFormField<String>(
              key: const Key('theme'),
              initialValue: _settings.theme,
              decoration: const InputDecoration(labelText: 'Appearance'),
              items: [
                for (final e in _themes.entries)
                  DropdownMenuItem(value: e.key, child: Text(e.value)),
              ],
              onChanged: (t) =>
                  setState(() => _settings = _settings.copyWith(theme: t)),
            ),
            const SizedBox(height: SarvixSpacing.xl),
            FilledButton(
              key: const Key('save-preferences'),
              onPressed: _busy || !ready ? null : _save,
              child: Text(_busy ? 'Saving…' : widget.submitLabel),
            ),
          ],
        );
      },
    );
  }
}

class OnboardingScreen extends ConsumerWidget {
  const OnboardingScreen({
    super.key,
    required this.name,
    required this.settings,
  });
  final String name;
  final Settings settings;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return FormPage(
      title: "Let's set things up",
      subtitle:
          'These choices shape how dates, times and money appear. You can '
          'change them later in Settings.',
      children: [
        PreferencesForm(
          name: name,
          settings: settings,
          submitLabel: 'Finish setup',
          completeOnboarding: true,
        ),
      ],
    );
  }
}

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(authControllerProvider).value;
    if (me == null) return const SizedBox.shrink();
    return FormPage(
      title: 'Settings',
      subtitle: me.user.email,
      children: [
        PreferencesForm(
          name: me.user.name,
          settings: me.settings,
          submitLabel: 'Save changes',
          onSaved: () =>
              ScaffoldMessenger.of(context)
                  .showSnackBar(const SnackBar(content: Text('Saved.'))),
        ),
        const SizedBox(height: SarvixSpacing.xl),
        Text(
          'Password, two-step verification, signed-in devices, data export '
          'and account deletion are managed on the web app for now.',
          style: Theme.of(context).textTheme.bodySmall,
        ),
      ],
    );
  }
}
