// Vault item shapes and category templates, matching
// web/src/modules/vault/items.ts. The browse part is readable once the Vault
// is unlocked; the secret part only with the view password.

class ItemBrowse {
  ItemBrowse({
    required this.title,
    this.username,
    this.url,
    List<String>? tags,
    Map<String, String>? info,
    this.hint,
    this.twoFactor,
  }) : tags = tags ?? [],
       info = info ?? {};
  String title;
  String? username;
  String? url;
  List<String> tags;
  Map<String, String> info;
  String? hint;
  bool? twoFactor;

  factory ItemBrowse.fromJson(Map<String, dynamic> j) => ItemBrowse(
    title: j['title'] as String? ?? '',
    username: j['username'] as String?,
    url: j['url'] as String?,
    tags: [for (final t in (j['tags'] as List? ?? const [])) t as String],
    info: {
      for (final e in ((j['info'] as Map?) ?? const {}).entries)
        e.key as String: e.value as String,
    },
    hint: j['hint'] as String?,
    twoFactor: j['twoFactor'] as bool?,
  );

  Map<String, dynamic> toJson() => {
    'title': title,
    'username': ?username,
    'url': ?url,
    'tags': tags,
    'info': info,
    'hint': ?hint,
    'twoFactor': ?twoFactor,
  };
}

class AttachmentRef {
  const AttachmentRef({
    required this.id,
    required this.fileId,
    required this.name,
    required this.mime,
    required this.size,
    required this.key,
  });
  final String id, fileId, name, mime, key;
  final int size;

  factory AttachmentRef.fromJson(Map<String, dynamic> j) => AttachmentRef(
    id: j['id'] as String,
    fileId: j['fileId'] as String,
    name: j['name'] as String,
    mime: j['mime'] as String,
    size: (j['size'] as num).toInt(),
    key: j['key'] as String,
  );
  Map<String, dynamic> toJson() => {
    'id': id,
    'fileId': fileId,
    'name': name,
    'mime': mime,
    'size': size,
    'key': key,
  };
}

class CustomField {
  CustomField({this.label = '', this.value = '', this.secret = true});
  String label;
  String value;
  bool secret;
  factory CustomField.fromJson(Map<String, dynamic> j) => CustomField(
    label: j['label'] as String? ?? '',
    value: j['value'] as String? ?? '',
    secret: j['secret'] as bool? ?? false,
  );
  Map<String, dynamic> toJson() => {
    'label': label,
    'value': value,
    'secret': secret,
  };
}

class ItemSecret {
  ItemSecret({
    this.password,
    List<({String password, String changedAt})>? history,
    Map<String, String>? secrets,
    List<CustomField>? custom,
    this.notes,
    List<AttachmentRef>? attachments,
  }) : history = history ?? [],
       secrets = secrets ?? {},
       custom = custom ?? [],
       attachments = attachments ?? [];
  String? password;
  List<({String password, String changedAt})> history;
  Map<String, String> secrets;
  List<CustomField> custom;
  String? notes;
  List<AttachmentRef> attachments;

  factory ItemSecret.fromJson(Map<String, dynamic> j) => ItemSecret(
    password: j['password'] as String?,
    history: [
      for (final h in (j['history'] as List? ?? const []))
        (
          password: (h as Map)['password'] as String,
          changedAt: h['changedAt'] as String,
        ),
    ],
    secrets: {
      for (final e in ((j['secrets'] as Map?) ?? const {}).entries)
        e.key as String: e.value as String,
    },
    custom: [
      for (final c in (j['custom'] as List? ?? const []))
        CustomField.fromJson((c as Map).cast<String, dynamic>()),
    ],
    notes: j['notes'] as String?,
    attachments: [
      for (final a in (j['attachments'] as List? ?? const []))
        AttachmentRef.fromJson((a as Map).cast<String, dynamic>()),
    ],
  );

  Map<String, dynamic> toJson() => {
    'password': ?password,
    'history': [
      for (final h in history)
        {'password': h.password, 'changedAt': h.changedAt},
    ],
    'secrets': secrets,
    'custom': [for (final c in custom) c.toJson()],
    'notes': ?notes,
    'attachments': [for (final a in attachments) a.toJson()],
  };

  /// Records a password change, keeping at least 2 previous passwords.
  ItemSecret withPassword(String? next, int keep, {DateTime? now}) {
    if (password == null || password == next) {
      return ItemSecret.fromJson(toJson())..password = next;
    }
    final copy = ItemSecret.fromJson(toJson());
    copy.history = [
      (
        password: password!,
        changedAt: (now ?? DateTime.now()).toUtc().toIso8601String(),
      ),
      ...history,
    ].take(keep < 2 ? 2 : keep).toList();
    copy.password = next;
    return copy;
  }
}

enum FieldKind { text, multiline, month, secret, secretMultiline }

class TemplateField {
  const TemplateField(this.key, this.label, this.kind, {this.placeholder});
  final String key, label;
  final FieldKind kind;
  final String? placeholder;
  bool get isSecret =>
      kind == FieldKind.secret || kind == FieldKind.secretMultiline;
}

class CategoryTemplate {
  const CategoryTemplate(
    this.label,
    this.icon, {
    required this.password,
    this.username,
    this.url = false,
    this.fields = const [],
  });
  final String label, icon;
  final bool password;
  final String? username;
  final bool url;
  final List<TemplateField> fields;
}

const _t = FieldKind.text;
const _s = FieldKind.secret;

const categoryTemplates = <String, CategoryTemplate>{
  'login': CategoryTemplate(
    'Login',
    '🔑',
    password: true,
    username: 'Username or email',
    url: true,
  ),
  'email': CategoryTemplate(
    'Email account',
    '✉️',
    password: true,
    username: 'Email address',
    url: true,
    fields: [TemplateField('server', 'Mail server', _t)],
  ),
  'social': CategoryTemplate(
    'Social media',
    '💬',
    password: true,
    username: 'Username',
    url: true,
  ),
  'banking': CategoryTemplate(
    'Banking',
    '🏦',
    password: true,
    username: 'Customer ID',
    url: true,
    fields: [
      TemplateField('bank', 'Bank', _t),
      TemplateField('accountNumber', 'Account number', _s),
      TemplateField('ifsc', 'Branch / routing code', _t),
      TemplateField('transactionPassword', 'Transaction password', _s),
    ],
  ),
  'card': CategoryTemplate(
    'Payment card',
    '💳',
    password: false,
    fields: [
      TemplateField('holder', 'Name on card', _t),
      TemplateField('number', 'Card number', _s),
      TemplateField('expiry', 'Expiry', FieldKind.month),
      TemplateField('issuer', 'Issuer', _t),
    ],
  ),
  'note': CategoryTemplate('Secure note', '📝', password: false),
  'wifi': CategoryTemplate(
    'Wi-Fi',
    '📶',
    password: true,
    fields: [
      TemplateField('ssid', 'Network name', _t),
      TemplateField('security', 'Security', _t, placeholder: 'WPA2, WPA3…'),
    ],
  ),
  'api_key': CategoryTemplate(
    'API key',
    '🧩',
    password: false,
    url: true,
    fields: [
      TemplateField('service', 'Service', _t),
      TemplateField('keyId', 'Key ID', _t),
      TemplateField('secret', 'Secret key', _s),
      TemplateField('expires', 'Expires', _t),
    ],
  ),
  'ssh_key': CategoryTemplate(
    'SSH key',
    '🖥️',
    password: false,
    username: 'User',
    fields: [
      TemplateField('host', 'Host', _t),
      TemplateField('publicKey', 'Public key', FieldKind.multiline),
      TemplateField('privateKey', 'Private key', FieldKind.secretMultiline),
      TemplateField('passphrase', 'Key passphrase', _s),
    ],
  ),
  'database': CategoryTemplate(
    'Database',
    '🗄️',
    password: true,
    username: 'User',
    fields: [
      TemplateField('host', 'Host', _t),
      TemplateField('port', 'Port', _t),
      TemplateField('database', 'Database', _t),
      TemplateField('connection', 'Connection string', _s),
    ],
  ),
  'cloud': CategoryTemplate(
    'Cloud account',
    '☁️',
    password: true,
    username: 'Account',
    url: true,
    fields: [TemplateField('accountId', 'Account ID', _t)],
  ),
  'license': CategoryTemplate(
    'Software licence',
    '📦',
    password: false,
    fields: [
      TemplateField('product', 'Product', _t),
      TemplateField('licensee', 'Licensed to', _t),
      TemplateField('key', 'Licence key', _s),
    ],
  ),
  'recovery_codes': CategoryTemplate(
    'Recovery codes',
    '🛟',
    password: false,
    url: true,
    fields: [TemplateField('codes', 'Codes', FieldKind.secretMultiline)],
  ),
  'shopping': CategoryTemplate(
    'Shopping',
    '🛍️',
    password: true,
    username: 'Username or email',
    url: true,
  ),
  'work': CategoryTemplate(
    'Work',
    '💼',
    password: true,
    username: 'Username',
    url: true,
  ),
  'custom': CategoryTemplate(
    'Other',
    '🔒',
    password: true,
    username: 'Username',
    url: true,
  ),
};

String? maskedHint(String? value) {
  final digits = value?.replaceAll(RegExp(r'[\s-]'), '') ?? '';
  return digits.length >= 4
      ? '•••• ${digits.substring(digits.length - 4)}'
      : null;
}

String? hostOf(String? url) {
  if (url == null || url.isEmpty) return null;
  final uri = Uri.tryParse(
    RegExp(r'^[a-z][a-z0-9+.-]*:', caseSensitive: false).hasMatch(url)
        ? url
        : 'https://$url',
  );
  final host = uri?.host ?? '';
  return host.isEmpty ? null : host.replaceFirst(RegExp(r'^www\.'), '');
}
