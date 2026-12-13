# 0018 Calendar sync and phone entry points

**Status:** Accepted (Phase 7)

## Google Calendar (server, two-way)

- **Consent** is a separate step from My Files, asking for `openid`, `email`,
  `calendar.calendarlist.readonly`, `calendar.events` and
  `calendar.app.created`. It reuses the Google OAuth client
  (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) and seals tokens with
  `STORAGE_TOKEN_KEY` (ADR 0013).
- Connecting must finish in the same browser session that started it, so the
  phone sends people to the web to connect.
- **Import:** the person picks Google calendars; each gets a Sarvix calendar.
  Pulls use Google's `syncToken`, so only changes come back.
- **Export:** Sarvix events go to a "Sarvix" calendar the app creates in
  Google. `ExternalEventLink` pairs each event with its Google copy, so nothing
  is duplicated.
- **Conflicts:** the newer change wins (events aren't money). The losing
  version is not kept.
- **Managed events** from the Vault, IDs, Fitness, Travel and Journey are
  exported only when the person opts in per module, and always with generic
  titles ("Password review", "Document renewal"), never usernames, numbers or
  notes.
- **Schedule:** the cron runs every five minutes and syncs each connection at
  most every 15 minutes; "Sync now" runs it at once.
- **Disconnect** can also remove the exported copies from Google; imported
  copies are deleted from Sarvix.
- **Limits:** single changed occurrences of a repeating Google event are
  skipped; complex repeat rules are simplified to what Sarvix supports.

## Apple and other phone calendars (on the phone)

- `device_calendar` gives EventKit on iOS (which covers iCloud) and
  CalendarProvider on Android. No Apple credential ever reaches Sarvix.
- The pairing of events is kept on the device in the encrypted offline store
  (content hashes detect changes). When both sides changed, the phone's
  version wins. Imported events use the account's time zone.
- Runs at most every 15 minutes while the app is open, and on demand from the
  sync button on the Calendar screen.

## Phone entry points

- **Links:** `sarvix://task/new`, `note/new`, `today`, `calendar`, `vault`
  (always asks to unlock) and `search`, passed to Flutter over the
  `sarvix/entry` channel. Anything else is ignored.
- **App shortcuts** (long-press on the icon, both platforms): Add task, New
  note, Search, Today.
- **Widgets** (`home_widget`, app group `group.com.sarvix.core`): today's
  events and tasks. They never show the Vault, IDs or health values, and show
  counts only ("2 events · 3 tasks today") unless the person turns on titles in
  the Menu. Sign-out clears them.
  - Android: `SarvixWidgetProvider` (RemoteViews) with an add button.
  - iOS: WidgetKit sources in `mobile/ios/SarvixWidget` (small, medium and
    lock-screen families).
- **Quick Settings tile** (Android): Add task.
- **App Intents** (iOS 16+): Add task, New note, Open Sarvix today. They
  appear in Shortcuts, so Siri, the Action button and Back Tap can run them.
  Android has no back-tap API; Pixel Quick Tap can open the app.

## Limits

- The iOS widget extension target and App Group need one-time Xcode setup
  (`mobile/ios/SarvixWidget/README.md`); iOS can't be built from this
  repository's Windows and Linux machines.
- `home_widget` asks for `glance-appwidget:1.+`; the Android build pins the
  stable 1.1.1 because the newest alpha needs compileSdk 37 in every module.
