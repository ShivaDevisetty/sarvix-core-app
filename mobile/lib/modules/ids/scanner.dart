import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image_picker/image_picker.dart';

/// Reads the text on a photo of a document, on the device (Google ML Kit).
/// The photo and the text are never uploaded or stored. Tests replace it.
class IdScanner {
  const IdScanner();

  /// Null when the person cancels.
  Future<String?> scan({required bool camera}) async {
    final photo = await ImagePicker().pickImage(
      source: camera ? ImageSource.camera : ImageSource.gallery,
      imageQuality: 95,
    );
    if (photo == null) return null;
    final recognizer = TextRecognizer();
    try {
      final result = await recognizer.processImage(
        InputImage.fromFilePath(photo.path),
      );
      return result.text;
    } finally {
      await recognizer.close();
    }
  }
}

final idScannerProvider = Provider<IdScanner>((_) => const IdScanner());

const _months = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];
final _dateRe = RegExp(
  r'(\d{4})[-./](\d{1,2})[-./](\d{1,2})|(\d{1,2})[-./ ](\d{1,2}|[A-Z]{3})[A-Z]*[-./ ](\d{4})',
  caseSensitive: false,
);

/// Dates in the text as ISO dates, in order (web/src/modules/ids/ocr.ts).
List<String> findDates(String text) {
  final out = <String>[];
  void push(int y, int m, int d) {
    final dt = DateTime.utc(y, m, d);
    if (y > 1900 && y < 2100 && dt.month == m && dt.day == d) {
      final iso = dt.toIso8601String().substring(0, 10);
      if (!out.contains(iso)) out.add(iso);
    }
  }

  for (final m in _dateRe.allMatches(text)) {
    if (m[1] != null) {
      push(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
    } else {
      final mm = m[5]!;
      final month = int.tryParse(mm) ?? _months.indexOf(mm.toUpperCase()) + 1;
      if (month > 0) push(int.parse(m[6]!), month, int.parse(m[4]!));
    }
  }
  return out;
}
