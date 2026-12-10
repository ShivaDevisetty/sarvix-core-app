// Pure My Journey logic, ported from web/src/modules/journey/logic.ts.

/// Hand-set progress wins; otherwise the share of steps done; done goals are 100.
int goalProgress(Map<String, Object?> goal) {
  if (goal['status'] == 'done') return 100;
  if (goal['progress'] case final num p) return p.toInt();
  final steps = ((goal['steps'] as List<Object?>?) ?? const [])
      .cast<Map<String, Object?>>();
  if (steps.isEmpty) return 0;
  final done = steps.where((s) => s['done'] == true).length;
  return (done / steps.length * 100 + 0.5).floor();
}

/// Which Realm landmark a milestone kind lives at (server KIND_LANDMARK).
const kindLandmark = {
  'childhood': 'hearth',
  'education': 'academy',
  'certification': 'academy',
  'course': 'academy',
  'skill': 'academy',
  'career': 'guild',
  'promotion': 'guild',
  'career_break': 'guild',
  'project': 'guild',
  'achievement': 'arena',
  'sport': 'arena',
  'fitness': 'arena',
  'travel': 'harbour',
  'residence': 'harbour',
  'financial': 'treasury',
  'life_event': 'hearth',
  'custom': 'hearth',
};

/// Future milestones go to the Observatory.
String landmarkOf(Map<String, Object?> m) => m['status'] == 'future'
    ? 'observatory'
    : kindLandmark[m['kind']] ?? 'hearth';

const milestoneKinds = [
  ('education', 'Education'),
  ('career', 'Career'),
  ('promotion', 'Promotion'),
  ('certification', 'Certification'),
  ('course', 'Course'),
  ('skill', 'Skill'),
  ('project', 'Project'),
  ('achievement', 'Achievement'),
  ('life_event', 'Life event'),
  ('travel', 'Travel'),
  ('residence', 'Residence'),
  ('fitness', 'Fitness'),
  ('sport', 'Sport or hobby'),
  ('financial', 'Financial'),
  ('career_break', 'Career break'),
  ('childhood', 'Childhood'),
  ('custom', 'Other'),
];

const goalCategories = [
  ('personal', 'Personal'),
  ('career', 'Career'),
  ('education', 'Education'),
  ('travel', 'Travel'),
  ('fitness', 'Fitness'),
  ('home', 'Home'),
  ('vehicle', 'Vehicle'),
  ('assets', 'Assets'),
  ('financial', 'Financial'),
];

/// Dawn 5–9, day 9–17, otherwise twilight, unless the person picked one.
String paletteFor(String appearance, DateTime now) {
  if (appearance != 'auto') return appearance;
  final h = now.hour;
  return h >= 5 && h < 9
      ? 'dawn'
      : h >= 9 && h < 17
      ? 'day'
      : 'twilight';
}

/// Swaps the day colours for a palette's in one pass, so a colour that was
/// just replaced is never replaced again.
String themedSvg(String svg, Map<String, String> palette) {
  if (palette.isEmpty) return svg;
  final re = RegExp(
    palette.keys.map(RegExp.escape).join('|'),
    caseSensitive: false,
  );
  return svg.replaceAllMapped(re, (m) => palette[m[0]!.toLowerCase()] ?? m[0]!);
}
