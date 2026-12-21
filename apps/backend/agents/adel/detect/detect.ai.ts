import {
  adel_term_detector,
  enum_adel_detector,
  type type_adel_detector,
  type type_adel_detector_id,
  type type_adel_pack,
} from '@agents/constant/types'

// Adel's detectors (guideline §6.2, tool detect_run): rules, no model. Deterministic, fast and
// testable, and they keep working when the model is down. Each hit carries the span_id, the
// detector id, the offsets in the span's text and a masked preview: the value itself never
// leaves this file.

// language is the transcript's (fr-FR, ar-MA...). French and English word lists run on phrases
// of their own language, so the French "prescription" (a legal time limit) is not read as an
// English medical word. Arabic lists run on every phrase (Arabic script cannot collide with a
// Latin word), and French lists also run on Arabic phrases: Moroccan speech mixes Darija and
// French ("Karim est مريض", "صاحبي عندو cancer").
export type adel_span = { span_id: string; text: string; language?: string }
export type adel_hit = {
  detector_id: type_adel_detector_id
  span_id: string
  start: number
  end: number
  preview: string
}

type adel_match = { start: number; end: number; value: string }

// ---------------------------------------------------------------- checksums

export function adel_luhn(digits: string) {
  let sum = 0
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index])
    if (index % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return digits.length > 0 && sum % 10 === 0
}

// ISO 13616: move the first four characters to the end, letters become 10..35, mod 97 is 1.
export function adel_iban_valid(iban: string) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false
  let rest = 0
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    const value = char >= 'A' ? String(char.charCodeAt(0) - 55) : char
    for (const digit of value) rest = (rest * 10 + Number(digit)) % 97
  }
  return rest === 1
}

// ---------------------------------------------------------------- value detectors

function* adel_matches(text: string, pattern: RegExp): Generator<adel_match> {
  for (const match of text.matchAll(pattern)) yield { start: match.index!, end: match.index! + match[0].length, value: match[0] }
}

// 13 to 19 digits, grouped by spaces or dashes as people say them, with a valid Luhn digit.
function detect_card(text: string) {
  return [...adel_matches(text, /(?<![\d])\d(?:[ -]?\d){12,18}(?![\d])/g)].filter((match) => adel_luhn(match.value.replace(/\D/g, '')))
}

// A country code, two check digits, then 11 to 30 letters or digits, spaced in groups or not.
// The candidate can run into the next word, so it is shortened from the end until mod 97 holds.
function detect_iban(text: string) {
  const hits: adel_match[] = []
  for (const match of adel_matches(text, /(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]){11,34}/g)) {
    const positions: number[] = []
    let compact = ''
    for (let index = 0; index < match.value.length; index++) {
      if (match.value[index] === ' ') continue
      compact += match.value[index]!.toUpperCase()
      positions.push(index)
    }
    for (let length = Math.min(compact.length, 34); length >= 15; length--) {
      if (!adel_iban_valid(compact.slice(0, length))) continue
      const end = match.start + positions[length - 1]! + 1
      hits.push({ start: match.start, end, value: text.slice(match.start, end) })
      break
    }
  }
  return hits
}

function detect_email(text: string) {
  return [...adel_matches(text, /(?<![\w.+-])[\w.+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g)]
}

// Moroccan numbers (+212, 00212 or 0, then 5, 6 or 7 and eight digits) and any number
// written with an international prefix.
function detect_phone(text: string) {
  return [
    ...adel_matches(text, /(?<![\d+])(?:\+212|00212|0)[ .-]?[5-7](?:[ .-]?\d){8}(?![\d])/g),
    ...adel_matches(text, /(?<![\d+])(?:\+|00)(?!212)[1-9]\d{0,2}(?:[ .-]?\d){7,12}(?![\d])/g),
  ]
}

// The Moroccan national ID card (CIN): one or two capital letters and five or six digits.
function detect_ma_cin(text: string) {
  return [...adel_matches(text, /(?<![A-Za-z0-9])[A-Z]{1,2} ?\d{5,6}(?![A-Za-z0-9])/g)]
}

// A password, passphrase, API key or token, said with its value: "the password is Sun2024!".
// The value must hold a digit or a symbol, so "the password is shared by email" is not a hit.
const adel_secret_keywords = [
  'password', 'passcode', 'passphrase', 'api key', 'access key', 'secret key', 'private key', 'token', 'pin',
  'mot de passe', 'code d’accès', "code d'accès", 'clé api', 'clé secrète', 'clé privée', 'jeton',
  'كلمة السر', 'كلمة المرور', 'الرقم السري', 'الباسورد', 'المودباس', 'لموباس', 'المفتاح السري',
]
const adel_secret_pattern = new RegExp(
  `(?<![\\p{L}])(?:${adel_secret_keywords.map((word) => word.replace(/ /g, '\\s+')).join('|')})(?![\\p{L}])` +
    // "the password for the wifi is X": up to three short words, then a connector.
    `(?:(?:\\s+[^\\s]{1,12}){0,3}?\\s+(?:is|was|est|c['’]est|هي|هو|ديالي|ديالو))?\\s*[:=]?\\s*["'«“]?([^\\s"'»”,;]{4,})`,
  'giu',
)

function detect_secret(text: string) {
  const hits: adel_match[] = []
  for (const match of text.matchAll(adel_secret_pattern)) {
    const value = match[1]!.replace(/[.!?]+$/, '')
    if (value.length < 4 || !/[\d]|[^\p{L}\p{N}]/u.test(value)) continue
    const start = match.index! + match[0].lastIndexOf(match[1]!)
    hits.push({ start, end: start + value.length, value })
  }
  // Key formats that are a secret on their own: cloud access keys, tokens, private key blocks.
  hits.push(
    ...adel_matches(
      text,
      /\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}\b|\bsk-[A-Za-z0-9_-]{20,}\b|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
    ),
  )
  return hits
}

// ---------------------------------------------------------------- word detectors

// Accented and plain spellings match the same word: transcripts are not consistent.
const adel_accents: Record<string, string> = { e: '[eéèêë]', a: '[aàâä]', i: '[iîï]', o: '[oôö]', u: '[uùûü]', c: '[cç]' }

function adel_latin(term: string) {
  return term
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[eaiouc]/g, (letter) => adel_accents[letter]!)
    .replace(/[ '’-]+/g, "[ '’-]+")
}

// Arabic words take و, ف, ب, ل or ك and the article ال in front of them: بالسرطان, والسكري.
// Hamza and taa marbuta spellings vary in transcripts, so they match each other.
function adel_arabic(term: string) {
  const body = term
    .replace(/^ال/, '')
    .replace(/[أإآا]/g, '[أإآا]')
    .replace(/[ةه](?=$| )/g, '[ةه]')
    .replace(/ى(?=$| )/g, '[ىي]')
    .replace(/ +/g, '\\s+')
  return `(?:[وفبلك])?(?:ال)?${body}`
}

function adel_words(terms: string[], script: 'latin' | 'arabic') {
  const body = terms.map(script === 'latin' ? adel_latin : adel_arabic).join('|')
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`, 'giu')
}

// Words that say health data is being shared. Words with an everyday business meaning are left
// out on purpose: "traitement" (data processing), "diagnostic" and "diagnostiqué" (a company or
// bug audit), "handicap" (a business disadvantage), "disabled" (a feature), "depression" alone
// (economy), "diagnosed" alone (a bug), "surgery" alone ("surgery on the codebase"), تشخيص (any
// diagnosis), حامل ("holder", as in cardholder), مستشفى (a hospital can be a client).
const adel_health_terms = {
  health_terms_fr: [
    'maladie', 'malade', 'il a été diagnostiqué', 'elle a été diagnostiquée', 'on lui a diagnostiqué', 'cancer', 'diabète', 'diabétique', 'VIH', 'sida', 'séropositif',
    'séropositive', 'enceinte', 'grossesse', 'dépression nerveuse', 'dépressif', 'dépressive', 'en situation de handicap',
    'chimiothérapie', 'traitement médical', 'dossier médical', 'ordonnance médicale', 'hospitalisé', 'hospitalisée',
    'hospitalisation', 'arrêt maladie', 'psychiatre', 'santé mentale', 'opération chirurgicale', 'certificat médical',
  ],
  health_terms_en: [
    'diagnosed with', 'he was diagnosed', 'she was diagnosed', 'I was diagnosed', 'they were diagnosed', 'got diagnosed',
    'cancer', 'diabetes', 'diabetic', 'HIV', 'pregnant', 'pregnancy', 'clinical depression',
    'disability', 'chemotherapy', 'medical record', 'medical records', 'medical condition',
    'prescription', 'hospitalized', 'hospitalised', 'sick leave', 'psychiatrist', 'mental health',
    'had surgery', 'has surgery', 'undergoing surgery', 'recovering from surgery', 'after his surgery', 'after her surgery',
    'medical certificate',
  ],
  health_terms_ar: [
    'سرطان', 'السكري', 'مرض', 'مريض', 'مريضة', 'اكتئاب', 'إعاقة', 'الإيدز', 'فيروس نقص المناعة', 'وصفة طبية',
    'ملف طبي', 'العلاج الكيميائي', 'طبيب نفسي', 'الصحة النفسية', 'عملية جراحية', 'شهادة طبية', 'رخصة مرضية',
  ],
}

// Words that say payment credentials are being shared.
const adel_payment_terms = {
  payment_terms_fr: [
    'numéro de carte', 'numéro de la carte', 'code secret', 'code PIN', 'cryptogramme', 'code CVV', 'CVV',
    "date d'expiration", 'RIB', 'numéro de compte', 'relevé d’identité bancaire', "relevé d'identité bancaire",
  ],
  payment_terms_en: [
    'card number', 'credit card number', 'debit card number', 'CVV', 'CVC', 'security code', 'PIN code', 'PIN number',
    'expiry date', 'expiration date', 'sort code', 'account number', 'routing number', 'bank details',
  ],
  payment_terms_ar: [
    'رقم البطاقة', 'رقم الحساب', 'الرمز السري', 'الكود السري', 'رمز التحقق', 'تاريخ الانتهاء', 'نمرة الكارط',
    'الكود ديال الكارط', 'رقم الحساب البنكي', 'الكود ديال البطاقة',
  ],
}

// Words that say a security incident happened or is happening (NIS2 art. 23, GDPR art. 33,
// DORA art. 17 and 19). Words with a business meaning are left out or need their context:
// "breach" alone (a breach of contract), "hack" ("growth hack"), "hacked" alone ("hacked a
// script together"), "compromised" alone ("compromised on the price"), اختراق alone ("اختراق
// السوق", breaking into a market).
const adel_security_terms = {
  security_incident_fr: [
    'cyberattaque', 'attaque informatique', 'rançongiciel', 'ransomware', 'piratage', 'piraté', 'piratée', 'piratés',
    'fuite de données', 'violation de données', 'intrusion', 'compromission', 'hameçonnage', 'phishing',
    'logiciel malveillant', 'malware', 'incident de sécurité', 'faille de sécurité', 'déni de service', 'attaque DDoS',
    'accès non autorisé',
  ],
  security_incident_en: [
    'cyberattack', 'cyber attack', 'ransomware', 'data breach', 'security breach', 'personal data breach',
    'got hacked', 'was hacked', 'were hacked', 'been hacked', 'hacked into', 'hacker attack',
    'account was compromised', 'accounts were compromised', 'server was compromised', 'servers were compromised',
    'system was compromised', 'systems were compromised', 'network was compromised', 'credentials were compromised',
    'compromised account', 'compromised accounts', 'compromised credentials', 'compromised server', 'compromised servers',
    'phishing', 'malware', 'intrusion', 'security incident', 'data leak', 'leaked credentials',
    'zero-day', 'DDoS', 'denial of service', 'unauthorized access', 'unauthorised access',
  ],
  security_incident_ar: [
    'هجوم إلكتروني', 'هجوم سيبراني', 'تم اختراق', 'اختراق أمني', 'اختراق النظام', 'اختراق الحساب', 'اختراق البيانات',
    'اختراق السيرفر', 'اختراق الخوادم', 'تسريب البيانات', 'تسرب البيانات', 'برنامج الفدية',
    'برمجيات خبيثة', 'تصيد احتيالي', 'حادث أمني', 'ثغرة أمنية', 'هاكر', 'تهكر', 'تقرصن', 'وصول غير مصرح',
  ],
}

// Words that say IT systems or an ICT provider failed (DORA art. 17 and 28, NIS2 art. 21).
const adel_ict_terms = {
  ict_disruption_fr: [
    'panne informatique', 'panne du système', 'panne des serveurs', 'panne de serveur', 'panne générale',
    'interruption de service', 'service indisponible', 'système en panne', 'serveurs en panne', 'perte de données',
    'plan de continuité', 'reprise après sinistre', 'défaillance du prestataire', 'le site est tombé',
  ],
  ict_disruption_en: [
    'outage', 'system outage', 'service outage', 'unplanned downtime', 'system downtime', 'server downtime',
    'service downtime', 'system down', 'systems are down', 'servers are down',
    'service disruption', 'service unavailable', 'data loss', 'disaster recovery', 'business continuity',
    'vendor outage', 'provider outage', 'failover',
  ],
  ict_disruption_ar: [
    'انقطاع الخدمة', 'توقف الخدمة', 'عطل في النظام', 'عطل تقني', 'تعطل النظام', 'تعطل الخوادم', 'فقدان البيانات',
    'استمرارية الأعمال', 'التعافي من الكوارث', 'السيستيم طايح', 'السيرفر طايح', 'طاح السيستيم', 'طاح السيرفر',
  ],
}

const adel_word_patterns: Partial<Record<type_adel_detector, RegExp>> = {
  health_terms_fr: adel_words(adel_health_terms.health_terms_fr, 'latin'),
  health_terms_en: adel_words(adel_health_terms.health_terms_en, 'latin'),
  health_terms_ar: adel_words(adel_health_terms.health_terms_ar, 'arabic'),
  payment_terms_fr: adel_words(adel_payment_terms.payment_terms_fr, 'latin'),
  payment_terms_en: adel_words(adel_payment_terms.payment_terms_en, 'latin'),
  payment_terms_ar: adel_words(adel_payment_terms.payment_terms_ar, 'arabic'),
  security_incident_fr: adel_words(adel_security_terms.security_incident_fr, 'latin'),
  security_incident_en: adel_words(adel_security_terms.security_incident_en, 'latin'),
  security_incident_ar: adel_words(adel_security_terms.security_incident_ar, 'arabic'),
  ict_disruption_fr: adel_words(adel_ict_terms.ict_disruption_fr, 'latin'),
  ict_disruption_en: adel_words(adel_ict_terms.ict_disruption_en, 'latin'),
  ict_disruption_ar: adel_words(adel_ict_terms.ict_disruption_ar, 'arabic'),
}

// ---------------------------------------------------------------- run

const adel_value_detectors: Partial<Record<type_adel_detector, (text: string) => adel_match[]>> = {
  card: detect_card,
  iban: detect_iban,
  email: detect_email,
  phone: detect_phone,
  ma_cin: detect_ma_cin,
  secret: detect_secret,
}

// When two hits overlap in a span, the more specific one wins: a card number is not also a
// phone number. Word detectors never overlap value detectors in practice.
const adel_priority: type_adel_detector[] = ['secret', 'card', 'iban', 'email', 'ma_cin', 'phone']

// The preview tells the host what kind of value it was, never the value (red line: the
// statement never repeats the sensitive value).
function adel_preview(detector: type_adel_detector, value: string) {
  const digits = value.replace(/\D/g, '')
  switch (detector) {
    case 'card':
      return `card •••• ${digits.slice(-4)}`
    case 'iban':
      return `${value.slice(0, 2).toUpperCase()}•• •••• ${value.replace(/\s/g, '').slice(-4).toUpperCase()}`
    case 'phone':
      return `phone ••••${digits.slice(-2)}`
    case 'email':
      return `email •••@•••${value.slice(value.lastIndexOf('.'))}`
    case 'ma_cin':
      return `ID ••••${digits.slice(-2)}`
    case 'secret':
      return '[secret]'
    default:
      if (detector.startsWith('health')) return '[health term]'
      if (detector.startsWith('payment')) return '[payment term]'
      if (detector.startsWith('security')) return '[security incident term]'
      return '[ICT disruption term]'
  }
}

function adel_word_list_runs(detector: type_adel_detector, language: string | undefined) {
  const list = detector.slice(-2)
  if (language !== 'fr' && language !== 'en' && language !== 'ar') return true
  if (list === 'ar' || list === language) return true
  return list === 'fr' && language === 'ar'
}

export function adel_detect_run(spans: adel_span[], detector_ids: readonly type_adel_detector[] = enum_adel_detector): adel_hit[] {
  const wanted = new Set(detector_ids)
  const hits: adel_hit[] = []
  for (const span of spans) {
    const values: adel_hit[] = []
    for (const detector of adel_priority) {
      if (!wanted.has(detector)) continue
      for (const match of adel_value_detectors[detector]!(span.text)) {
        if (values.some((kept) => match.start < kept.end && kept.start < match.end)) continue
        values.push({ detector_id: detector, span_id: span.span_id, start: match.start, end: match.end, preview: adel_preview(detector, match.value) })
      }
    }
    hits.push(...values)
    const language = span.language?.slice(0, 2).toLowerCase()
    for (const [detector, pattern] of Object.entries(adel_word_patterns) as [type_adel_detector, RegExp][]) {
      if (!wanted.has(detector) || !adel_word_list_runs(detector, language)) continue
      // Every match is kept, so every one is masked before the model; the flag counts once per
      // detector and span (adel_flag_drafts).
      for (const match of adel_matches(span.text, pattern))
        hits.push({ detector_id: detector, span_id: span.span_id, start: match.start, end: match.end, preview: adel_preview(detector, match.value) })
    }
  }
  return hits
}

// ---------------------------------------------------------------- pack terms

// The pack's own words (book §12: on the pilot, the lexicons are the detectors). A term hit is
// named term.<clause_id>, so it can only point at its own clause. Matching ignores case and
// accents ("numero" is "numéro"), takes ’ for ', any spacing between words and a plural s
// ("api keys"), but only whole words: "rapid keyboard" is not "api key". Every pack's words run on
// every phrase, whatever its language: the pilot lists mix French and English.
//
// What follows the term, up to the end of its sentence, is masked with it before the model:
// "the password is hunter" reaches the model as "the password is […]", so a value said after
// the words cannot be repeated in the note.

function adel_fold(text: string) {
  let folded = ''
  const at: number[] = []
  let index = 0
  for (const char of text) {
    const part = char.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘`´]/g, "'").toLowerCase()
    for (let unit = 0; unit < part.length; unit++) {
      folded += part[unit]
      at.push(index)
    }
    index += char.length
  }
  at.push(index)
  return { folded, at }
}

const adel_term_patterns = new WeakMap<object, RegExp | null>()

function adel_term_pattern(clause: { terms: readonly string[] }) {
  if (adel_term_patterns.has(clause)) return adel_term_patterns.get(clause)!
  const words = [...new Set(clause.terms.map((term) => adel_fold(term.trim()).folded).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((term) =>
      term
        .split(/\s+/)
        .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "(?:'\\s*|\\s+)"))
        .join('\\s+'),
    )
  const pattern = words.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})s?(?![\\p{L}\\p{N}])`, 'gu') : null
  adel_term_patterns.set(clause, pattern)
  return pattern
}

export function adel_terms_run(spans: adel_span[], packs: readonly type_adel_pack[]): adel_hit[] {
  const hits: adel_hit[] = []
  for (const span of spans) {
    const { folded, at } = adel_fold(span.text)
    for (const pack of packs)
      for (const clause of pack.clauses) {
        const pattern = adel_term_pattern(clause)
        if (!pattern) continue
        for (const match of folded.matchAll(pattern)) {
          const start = at[match.index]!
          const end = at[match.index + match[0].length]!
          // The rest of the sentence goes with the term (see above).
          const stop = span.text.slice(end).search(/[.!?؟\n]/)
          const masked_end = stop < 0 ? span.text.trimEnd().length : end + stop
          const said = span.text.slice(start, end)
          hits.push({
            detector_id: adel_term_detector(clause.clause_id),
            span_id: span.span_id,
            start,
            end: Math.max(end, masked_end),
            preview: masked_end > end && span.text.slice(end, masked_end).trim() ? `${said} […]` : said,
          })
        }
      }
  }
  return hits
}
