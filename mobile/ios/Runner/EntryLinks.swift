import Flutter
import UIKit

/// Passes sarvix:// links (widgets, App Intents, other apps) to the Flutter
/// app over the "sarvix/entry" channel (docs/adr/0018). A link that arrives
/// before the app is listening is kept until it asks for it.
final class EntryLinks {
  static let shared = EntryLinks()
  private var channel: FlutterMethodChannel?
  private var pending: String?
  private var listening = false

  func attach(messenger: FlutterBinaryMessenger) {
    let channel = FlutterMethodChannel(name: "sarvix/entry", binaryMessenger: messenger)
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self = self else { return result(nil) }
      if call.method == "initial" {
        self.listening = true
        let link = self.pending
        self.pending = nil
        result(link)
      } else {
        result(FlutterMethodNotImplemented)
      }
    }
    self.channel = channel
  }

  func open(_ url: URL) {
    guard url.scheme == "sarvix" else { return }
    if listening, let channel = channel {
      channel.invokeMethod("open", arguments: url.absoluteString)
    } else {
      pending = url.absoluteString
    }
  }

  /// Called by App Intents, which run before the app comes forward.
  func queue(_ link: String) {
    if let url = URL(string: link) { open(url) }
  }
}
