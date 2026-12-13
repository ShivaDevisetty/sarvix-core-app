import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:receive_sharing_intent/receive_sharing_intent.dart';

import 'travel_screen.dart';

/// Text shared into Sarvix from another app (for example a place shared from
/// Google Maps). Empty off the phone, so widget tests never touch the plugin.
final sharedTextProvider = Provider<Stream<String>>((ref) => _deviceShares());

Stream<String> _deviceShares() async* {
  if (!(Platform.isAndroid || Platform.isIOS)) return;
  final intake = ReceiveSharingIntent.instance;
  try {
    for (final f in await intake.getInitialMedia()) {
      yield f.path;
    }
    await intake.reset();
  } on Exception {
    // Nothing shared at launch, or sharing isn't set up on this device.
  }
  yield* intake.getMediaStream().expand((files) => files.map((f) => f.path));
}

final _link = RegExp(r'https?://\S+');

/// Opens the Travel place form when a maps link is shared into the app.
class ShareIntake extends ConsumerStatefulWidget {
  const ShareIntake({super.key, required this.child});
  final Widget child;

  @override
  ConsumerState<ShareIntake> createState() => _ShareIntakeState();
}

class _ShareIntakeState extends ConsumerState<ShareIntake> {
  StreamSubscription<String>? _sub;

  @override
  void initState() {
    super.initState();
    _sub = ref.read(sharedTextProvider).listen(_received, onError: (_) {});
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  void _received(String text) {
    final url = _link.firstMatch(text)?[0];
    if (url == null || !mounted) return;
    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => TravelScreen(sharedLink: url)),
    );
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
