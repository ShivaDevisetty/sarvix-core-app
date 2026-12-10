import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

/// Opens the camera and returns the first food barcode it reads, or null.
/// Replaced with a fake in widget tests.
typedef BarcodeScan = Future<String?> Function(BuildContext context);

final barcodeScanProvider = Provider<BarcodeScan>(
  (ref) =>
      (context) => Navigator.of(
        context,
      ).push<String>(MaterialPageRoute(builder: (_) => const _ScannerPage())),
);

class _ScannerPage extends StatefulWidget {
  const _ScannerPage();

  @override
  State<_ScannerPage> createState() => _ScannerPageState();
}

class _ScannerPageState extends State<_ScannerPage> {
  final _controller = MobileScannerController(
    formats: const [
      BarcodeFormat.ean13,
      BarcodeFormat.ean8,
      BarcodeFormat.upcA,
      BarcodeFormat.upcE,
    ],
  );
  bool _done = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Scan a barcode')),
    body: MobileScanner(
      controller: _controller,
      onDetect: (capture) {
        final code = capture.barcodes
            .map((b) => b.rawValue)
            .whereType<String>()
            .firstOrNull;
        if (code == null || _done) return;
        _done = true;
        Navigator.of(context).pop(code);
      },
      errorBuilder: (context, error) => const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            "The camera isn't available. Allow camera access in Settings, or search by name.",
          ),
        ),
      ),
    ),
  );
}
