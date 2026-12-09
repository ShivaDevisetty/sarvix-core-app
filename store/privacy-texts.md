# Store privacy texts

The privacy policy URL is still to be chosen; add it to
`mobile/ios/fastlane/metadata/en-GB/privacy_url.txt` and the Play Console.

Shared source for the Play Console Data safety form, the Health Connect
declaration and App Store privacy answers (docs/adr/0019). Keep in step with
the app's permission prompts.

## Health (Fitness)
- **What:** the health data the person chooses, read only: steps, distance,
  exercise, calories, heart rate (and resting heart rate, variability), sleep,
  oxygen saturation, respiratory rate, weight, body fat and basal metabolic
  rate.
- **Why:** shown in Fitness alongside what the person records by hand.
- **Android:** Health Connect read permissions only (plus read of history);
  the rationale is shown through `START_VIEW_PERMISSION_USAGE`. Health data is
  never used for advertising, never sold, and never shared with third parties.
- **iOS:** HealthKit read access only (NSHealthShareUsageDescription). No
  HealthKit data is written.

## Location (Travel)
- **What:** approximate location (Android coarse location; iOS when in use),
  only when the person taps Recenter on the Travel map.
- **Why:** to centre the map. It is not stored. No background location.

## Camera and photos (Notes, My Files, My IDs)
- **What:** photos the person takes or picks to attach to a note, task, My
  Files or an ID document, to scan an ID, or to scan a food barcode.
- **Why:** to attach or scan them. ID documents and Vault attachments are
  encrypted on the device before upload.

## Biometrics (Vault)
- Face ID / fingerprint unlocks the Vault on the device. Biometric data never
  leaves the operating system.

## Calendars (Calendar sync)
- **What:** read and write access to the calendars the person chooses.
- **Why:** two-way sync between Sarvix and the phone's calendars. Event
  details stay on the device and in the person's Sarvix account.

## Data handling summary
- Data is encrypted in transit. Vault and My IDs contents are encrypted on
  the device before upload. (Have the Vault's external security review done
  before describing its encryption in store listings.)
- The person can export or delete their account and data from Settings ›
  Security and data.
- No advertising SDKs, no analytics SDKs, no data sold.
