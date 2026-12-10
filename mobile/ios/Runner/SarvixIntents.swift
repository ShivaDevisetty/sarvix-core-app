import AppIntents

// App Intents (docs/adr/0018): they appear in the Shortcuts app and can be
// run from Siri, the Action button or Back Tap (Settings › Accessibility ›
// Touch › Back Tap › choose the "Add task" or "Add expense" shortcut).

@available(iOS 16.0, *)
struct AddTaskIntent: AppIntent {
  static var title: LocalizedStringResource = "Add task"
  static var description = IntentDescription("Opens Sarvix to add a task to My Day.")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    EntryLinks.shared.queue("sarvix://task/new")
    return .result()
  }
}

@available(iOS 16.0, *)
struct NewNoteIntent: AppIntent {
  static var title: LocalizedStringResource = "New note"
  static var description = IntentDescription("Opens Sarvix to write a note.")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    EntryLinks.shared.queue("sarvix://note/new")
    return .result()
  }
}

@available(iOS 16.0, *)
struct AddExpenseIntent: AppIntent {
  static var title: LocalizedStringResource = "Add expense"
  static var description = IntentDescription("Opens Sarvix at Quick Expense in Cashflow.")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    EntryLinks.shared.queue("sarvix://expense/new")
    return .result()
  }
}

@available(iOS 16.0, *)
struct OpenTodayIntent: AppIntent {
  static var title: LocalizedStringResource = "Open Sarvix today"
  static var description = IntentDescription("Opens Sarvix at today's events and tasks.")
  static var openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult {
    EntryLinks.shared.queue("sarvix://today")
    return .result()
  }
}

@available(iOS 16.0, *)
struct SarvixShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: AddTaskIntent(), phrases: ["Add a task in \(.applicationName)"])
    AppShortcut(intent: NewNoteIntent(), phrases: ["New note in \(.applicationName)"])
    AppShortcut(intent: AddExpenseIntent(), phrases: ["Add an expense in \(.applicationName)"])
    AppShortcut(intent: OpenTodayIntent(), phrases: ["Open \(.applicationName) today"])
  }
}
