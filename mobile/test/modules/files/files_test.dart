import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sarvix_core/modules/files/files_screen.dart';
import 'package:sarvix_core/modules/files/upload.dart';

import '../auth/auth_flow_test.dart' show pumpApp;
import '../auth/fake_server.dart';
import '../productivity_test.dart' show openFromMenu;

/// Hands the screen prepared files instead of opening the platform pickers.
class FakePicker implements UploadPicker {
  final queue = <UploadSource>[];
  @override
  Future<UploadSource?> camera() async =>
      queue.isEmpty ? null : queue.removeAt(0);
  @override
  Future<List<UploadSource>> files() async {
    final all = [...queue];
    queue.clear();
    return all;
  }
}

BytesSource textFile(String name, String text) =>
    BytesSource(name, Uint8List.fromList(utf8.encode(text)));

Future<(FakeServer, FakePicker)> start(
  WidgetTester tester, [
  void Function(FakeServer)? seed,
]) async {
  final server = FakeServer(onboarded: true);
  seed?.call(server);
  final picker = FakePicker();
  await pumpApp(
    tester,
    server,
    storedToken: server.issueToken(),
    overrides: [uploadPickerProvider.overrideWithValue(picker)],
  );
  return (server, picker);
}

void main() {
  group('upload helpers', () {
    test('hashes, types and sizes', () async {
      expect(
        await sha256Of(textFile('a.txt', 'abc')),
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
      expect(mimeTypeFor('Scan.PDF'), 'application/pdf');
      expect(mimeTypeFor('archive.unknown'), 'application/octet-stream');
      expect(formatSize(900), '900 B');
      expect(formatSize(1536), '1.5 KB');
      expect(formatSize(250 * 1024 * 1024), '250 MB');
    });
  });

  testWidgets('connect storage, upload in chunks and open the file', (
    tester,
  ) async {
    final (server, picker) = await start(tester);
    await openFromMenu(tester, 'menu-files');
    expect(find.text('Choose where your files live'), findsOneWidget);

    await tester.tap(find.byKey(const Key('connect-dev')));
    await tester.pumpAndSettle();
    expect(
      find.text('Nothing here yet. Upload photos and documents.'),
      findsOneWidget,
    );

    picker.queue.add(textFile('Rent receipt.txt', 'Paid 25000 on 1 Dec'));
    await tester.tap(find.byKey(const Key('files-upload')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('upload-files')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('file-Rent receipt.txt')), findsOneWidget);
    expect(server.files.single['status'], 'ready');
    final chunks = server.requests
        .where((r) => r.url.host == FakeServer.uploadHost)
        .toList();
    expect(chunks, hasLength(5)); // 19 bytes in 4-byte chunks
    expect(
      chunks.every((r) => !r.headers.containsKey('authorization')),
      isTrue,
      reason: 'the Sarvix token must never reach the storage provider',
    );

    await tester.tap(find.byKey(const Key('file-Rent receipt.txt')));
    await tester.pumpAndSettle();
    expect(find.text('Paid 25000 on 1 Dec'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();

    // The same content again is recognised as a duplicate.
    picker.queue.add(textFile('Copy.txt', 'Paid 25000 on 1 Dec'));
    await tester.tap(find.byKey(const Key('files-upload')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('upload-files')));
    await tester.pumpAndSettle();
    expect(find.text('Already in My Files; using that copy'), findsOneWidget);
    expect(server.files, hasLength(1));
  });

  testWidgets('folders, trash and restore', (tester) async {
    final (server, _) = await start(tester, (s) {
      s.connectStorage();
      s.addFile('Passport scan.pdf');
    });
    await openFromMenu(tester, 'menu-files');

    await tester.tap(find.byKey(const Key('files-new-folder')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('name-field')), 'Travel');
    await tester.tap(find.byKey(const Key('name-save')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('folder-Travel')), findsOneWidget);

    await tester.tap(find.byKey(const Key('file-menu-Passport scan.pdf')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Move to Trash'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('file-Passport scan.pdf')), findsNothing);

    await tester.tap(find.byKey(const Key('files-view-trash')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('file-menu-Passport scan.pdf')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Restore'));
    await tester.pumpAndSettle();
    expect(server.files.single['deletedAt'], isNull);
  });

  testWidgets('notes attach files from My Files and the camera', (
    tester,
  ) async {
    late Map<String, Object?> note;
    final (server, picker) = await start(tester, (s) {
      s.connectStorage();
      s.addFile('Lease.pdf');
      note = s.addNote('Flat paperwork');
    });
    await tester.tap(
      find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text('Notes'),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Flat paperwork'));
    await tester.pumpAndSettle();

    final attach = find.byKey(const Key('attach-file'));
    await tester.scrollUntilVisible(
      attach,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.tap(attach);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('attach-existing')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('pick-Lease.pdf')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('attachment-Lease.pdf')), findsOneWidget);

    picker.queue.add(textFile('Meter.jpg', 'not really a photo'));
    await tester.tap(find.byKey(const Key('attach-camera')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('attachment-Meter.jpg')), findsOneWidget);
    expect(
      server.links.where((l) => l.$2 == 'note' && l.$3 == note['id']),
      hasLength(2),
    );
  });
}
