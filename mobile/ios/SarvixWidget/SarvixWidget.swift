import SwiftUI
import WidgetKit

// Home-screen and lock-screen widgets (docs/adr/0018). The app writes a
// summary into the shared App Group after it syncs: today's events and
// tasks only, never the Vault, My IDs or health values, and counts only
// unless the person turns titles on.

private let group = UserDefaults(suiteName: "group.com.sarvix.core")

struct TodayEntry: TimelineEntry {
  let date: Date
  let summary: String
  let lines: [String]
}

struct TodayProvider: TimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: Date(), summary: "2 events · 3 tasks today", lines: [])
  }

  func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
    completion(read())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
    // The app asks for a reload whenever it syncs; refresh hourly otherwise.
    completion(Timeline(entries: [read()], policy: .after(Date().addingTimeInterval(3600))))
  }

  private func read() -> TodayEntry {
    let summary = group?.string(forKey: "summary") ?? "Open Sarvix to see today"
    let lines = ["line1", "line2", "line3"].compactMap { group?.string(forKey: $0) }.filter { !$0.isEmpty }
    return TodayEntry(date: Date(), summary: summary, lines: lines)
  }
}

struct TodayView: View {
  @Environment(\.widgetFamily) var family
  let entry: TodayEntry

  var body: some View {
    switch family {
    case .accessoryInline:
      Text(entry.summary)
    case .accessoryCircular:
      Image(systemName: "checklist")
    case .accessoryRectangular:
      VStack(alignment: .leading) {
        Text(entry.summary).font(.headline)
        if let first = entry.lines.first { Text(first).lineLimit(1) }
      }
    default:
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text(entry.summary).font(.headline).lineLimit(2)
          Spacer()
          if family == .systemMedium {
            Link(destination: URL(string: "sarvix://expense/new")!) {
              Image(systemName: "creditcard.circle.fill").font(.title2)
                .accessibilityLabel("Add expense")
            }
            Link(destination: URL(string: "sarvix://task/new")!) {
              Image(systemName: "plus.circle.fill").font(.title2)
                .accessibilityLabel("Add task")
            }
          }
        }
        ForEach(entry.lines.prefix(family == .systemSmall ? 2 : 3), id: \.self) { line in
          Text(line).font(.subheadline).lineLimit(1)
        }
        Spacer(minLength: 0)
      }
    }
  }
}

@main
struct SarvixWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SarvixWidget", provider: TodayProvider()) { entry in
      if #available(iOS 17.0, *) {
        TodayView(entry: entry)
          .widgetURL(URL(string: "sarvix://today"))
          .containerBackground(.fill.tertiary, for: .widget)
      } else {
        TodayView(entry: entry)
          .widgetURL(URL(string: "sarvix://today"))
          .padding()
      }
    }
    .configurationDisplayName("Sarvix today")
    .description("Today's events and tasks.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryInline, .accessoryCircular, .accessoryRectangular])
  }
}
