# Sarvix widget and App Intents (iOS)

These sources are ready but the Xcode project does not include them yet:
adding targets needs Xcode on a Mac, and this repository is built on
Windows and Linux. One-time steps in Xcode (docs/adr/0018):

1. **Widget extension.** File › New › Target › Widget Extension, named
   `SarvixWidget`, no Live Activity, no configuration intent. Delete the
   generated Swift file and add `SarvixWidget.swift`, `Info.plist` and
   `SarvixWidget.entitlements` from this folder to the new target.
   Deployment target: iOS 16.
2. **App Group.** In Signing & Capabilities add the App Groups capability
   with `group.com.sarvix.core` to both the Runner and SarvixWidget targets
   (Runner's entitlement is already in `Runner/Runner.entitlements`).
3. **App Intents.** Check that `Runner/SarvixIntents.swift` and
   `Runner/EntryLinks.swift` are members of the Runner target (drag them
   into the Runner group if Xcode doesn't list them).
4. Build once on a device or simulator, then long-press the home screen to
   add "Sarvix today", and open the Shortcuts app to see "Add task".

The Flutter side (`lib/app/entry_points.dart`) writes the widget data with
`home_widget` and handles `sarvix://` links from the widget and intents.
