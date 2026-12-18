import {
  azimuth_answer_max,
  azimuth_row_cap,
  type type_azimuth_column_type,
  type type_azimuth_filter_op,
  type type_azimuth_language,
} from '@agents/constant/types'
import type { type_azimuth_refusal } from '@contracts/room'

export type azimuth_answer_column = { name: string; type: type_azimuth_column_type | string; unit: string | null; masked: boolean }
export type azimuth_answer_row = Record<string, string | number | null>
export type azimuth_answer_filter = { column: string; op: type_azimuth_filter_op; value: (string | number)[] }

export const enum_azimuth_not_sure = [
  'timeout',
  'source_error',
  'plan_invalid',
  'expired',
  'model_timeout',
  'model_invalid',
  'model_error',
  'unavailable',
  'unclear',
] as const

export type type_azimuth_not_sure = (typeof enum_azimuth_not_sure)[number]

const azimuth_locale: Record<type_azimuth_language, string> = { en: 'en-US', fr: 'fr-FR', ar: 'ar-MA' }
const azimuth_placeholder = /\{r(\d{1,3})\.([a-z][a-z0-9_]{0,62})\}/g
const azimuth_template_rows_max = 10

const azimuth_fr_words = new Set([
  'combien', 'quel', 'quelle', 'quels', 'quelles', 'est', 'sont', 'les', 'des', 'du', 'au', 'aux', 'pour', 'avec', 'dans', 'sur',
  'ventes', 'chiffre', 'trimestre', 'ville', 'par', 'une', 'et', 'ou', 'vendu', 'nous', 'avons', 'mois', 'annee',
])
const azimuth_en_words = new Set([
  'how', 'much', 'many', 'what', 'which', 'is', 'are', 'the', 'of', 'in', 'for', 'with', 'sales', 'quarter', 'city', 'by', 'and',
  'did', 'we', 'sell', 'were', 'was', 'top', 'month', 'year', 'last', 'this',
])

const azimuth_text = {
  source: {
    en: (title: string, count: number, top: boolean) => `Source: ${title} · ${top ? `top ${count} rows` : `${count} ${count === 1 ? 'row' : 'rows'}`}.`,
    fr: (title: string, count: number, top: boolean) => `Source : ${title} · ${top ? `${count} premières lignes` : `${count} ${count === 1 ? 'ligne' : 'lignes'}`}.`,
    ar: (title: string, count: number, top: boolean) => `المصدر: ${title} · ${top ? `أول ${count} صفوف` : `${count} ${count === 1 ? 'صف' : 'صفوف'}`}.`,
  },
  no_rows: {
    en: (conditions: string) => (conditions ? `No row matches: ${conditions}.` : 'The view has no rows.'),
    fr: (conditions: string) => (conditions ? `Aucune ligne ne correspond : ${conditions}.` : 'La vue ne contient aucune ligne.'),
    ar: (conditions: string) => (conditions ? `لا يوجد صف يطابق: ${conditions}.` : 'لا يحتوي هذا العرض على أي صف.'),
  },
  no_view: {
    en: () => "No approved view answers this question. I don't estimate figures from the meeting.",
    fr: () => "Aucune vue approuvée ne répond à cette question. Je n'estime pas de chiffres à partir de la réunion.",
    ar: () => 'لا يوجد عرض بيانات معتمد يجيب عن هذا السؤال. لا أقدّر الأرقام انطلاقًا من الاجتماع.',
  },
  no_grant: {
    en: (title: string | null) => `You don't have access to ${title ? `"${title}"` : 'this data'}. Ask your administrator.`,
    fr: (title: string | null) => `Vous n'avez pas accès à ${title ? `« ${title} »` : 'ces données'}. Demandez à votre administrateur.`,
    ar: (title: string | null) => `ليس لديك صلاحية الوصول إلى ${title ? `«${title}»` : 'هذه البيانات'}. اطلبها من المسؤول.`,
  },
  cap: {
    en: (cap: number, hint: string) => `This returns more than ${cap} rows. Narrow the question${hint ? `, for example by ${hint}` : ''}.`,
    fr: (cap: number, hint: string) => `Le résultat dépasse ${cap} lignes. Précisez la question${hint ? `, par exemple par ${hint}` : ''}.`,
    ar: (cap: number, hint: string) => `النتيجة تتجاوز ${cap} صفًا. حدّد السؤال أكثر${hint ? `، مثلًا حسب ${hint}` : ''}.`,
  },
  cap_time: {
    en: (hint: string) => `This query takes too long to run. Narrow the question${hint ? `, for example by ${hint}` : ''}.`,
    fr: (hint: string) => `Cette requête prend trop de temps. Précisez la question${hint ? `, par exemple par ${hint}` : ''}.`,
    ar: (hint: string) => `هذا الاستعلام يستغرق وقتًا طويلًا. حدّد السؤال أكثر${hint ? `، مثلًا حسب ${hint}` : ''}.`,
  },
  gate_unconfigured: {
    en: () => "Azimuth is not connected to company data yet. I don't estimate figures from the meeting.",
    fr: () => "Azimuth n'est pas encore connecté aux données de l'entreprise. Je n'estime pas de chiffres à partir de la réunion.",
    ar: () => 'أزيموت غير مرتبط ببيانات الشركة بعد. لا أقدّر الأرقام انطلاقًا من الاجتماع.',
  },
  pack_block: {
    en: (clause: string) => `The loaded compliance pack blocks this data (clause ${clause}).`,
    fr: (clause: string) => `Le pack de conformité chargé bloque ces données (clause ${clause}).`,
    ar: (clause: string) => `حزمة الامتثال المحمّلة تحجب هذه البيانات (البند ${clause}).`,
  },
  not_sure: {
    en: (reason: string) => `I'm not sure: ${reason}.`,
    fr: (reason: string) => `Je ne suis pas sûr : ${reason}.`,
    ar: (reason: string) => `لست متأكدًا: ${reason}.`,
  },
  or: { en: ' or ', fr: ' ou ', ar: ' أو ' },
  colon: { en: ': ', fr: ' : ', ar: ': ' },
} as const

const azimuth_not_sure_text: Record<type_azimuth_not_sure, Record<type_azimuth_language, string>> = {
  timeout: {
    en: 'the data source did not answer in time',
    fr: "la source de données n'a pas répondu à temps",
    ar: 'مصدر البيانات لم يجب في الوقت المحدد',
  },
  source_error: {
    en: 'the data source returned an error',
    fr: 'la source de données a renvoyé une erreur',
    ar: 'مصدر البيانات أعاد خطأ',
  },
  plan_invalid: {
    en: 'I could not turn this question into a valid query',
    fr: "je n'ai pas pu transformer cette question en requête valide",
    ar: 'لم أستطع تحويل هذا السؤال إلى استعلام صالح',
  },
  expired: {
    en: 'the query expired before it ran',
    fr: "la requête a expiré avant d'être exécutée",
    ar: 'انتهت صلاحية الاستعلام قبل تنفيذه',
  },
  model_timeout: {
    en: 'Azimuth took too long to answer, ask again in a moment',
    fr: 'Azimuth a mis trop de temps à répondre, reposez la question dans un instant',
    ar: 'استغرق أزيموت وقتًا طويلًا للإجابة، أعد السؤال بعد لحظة',
  },
  model_invalid: {
    en: 'Azimuth could not build a plan in the expected form',
    fr: "Azimuth n'a pas pu construire un plan dans la forme attendue",
    ar: 'لم يتمكن أزيموت من بناء خطة بالشكل المطلوب',
  },
  model_error: {
    en: 'Azimuth is not available right now',
    fr: "Azimuth n'est pas disponible pour le moment",
    ar: 'أزيموت غير متاح حاليًا',
  },
  unavailable: {
    en: 'Azimuth answers questions asked in a meeting, from the Azimuth box or by voice',
    fr: "Azimuth répond aux questions posées en réunion, dans l'encadré Azimuth ou à voix haute",
    ar: 'يجيب أزيموت عن الأسئلة المطروحة أثناء الاجتماع، كتابةً أو صوتًا',
  },
  unclear: {
    en: 'the question does not say enough to pick the data',
    fr: 'la question ne précise pas assez les données voulues',
    ar: 'السؤال لا يحدد البيانات المطلوبة بما يكفي',
  },
}

const azimuth_op_sign: Record<type_azimuth_filter_op, string> = { eq: '=', gte: '≥', lte: '≤', in: 'in' }

export function azimuth_language_hint(value: string | null | undefined): type_azimuth_language | null {
  const code = value?.trim().toLowerCase() ?? ''
  if (/^(ar|ary)\b/.test(code)) return 'ar'
  if (/^fr\b/.test(code)) return 'fr'
  if (/^en\b/.test(code)) return 'en'
  return null
}

export function azimuth_language(text: string, hints: readonly (string | null | undefined)[] = []): type_azimuth_language {
  if (/[؀-ۿ]/.test(text)) return 'ar'
  const words = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}]+/u)
  const fr = words.filter((word) => azimuth_fr_words.has(word)).length + (/[éèêàçùœ]/i.test(text) ? 2 : 0)
  const en = words.filter((word) => azimuth_en_words.has(word)).length
  if (fr > en) return 'fr'
  if (en > fr) return 'en'
  return hints.map(azimuth_language_hint).find((hint) => hint !== null) ?? 'en'
}

export function azimuth_digits(text: string) {
  return text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
}

export function azimuth_numbers(...texts: string[]) {
  const numbers = new Set<string>()
  for (const text of texts) for (const run of azimuth_digits(text).match(/\d+/g) ?? []) numbers.add(run.replace(/^0+(?=\d)/, ''))
  return numbers
}

export function azimuth_figure_check(text: string, rows: readonly azimuth_answer_row[], columns: readonly azimuth_answer_column[], allowed: ReadonlySet<string>) {
  const names = new Set(columns.map((column) => column.name))
  const placeholders = [...text.matchAll(azimuth_placeholder)]
  if (!placeholders.length) return { ok: false as const, reason: 'no_placeholder' as const }
  if (placeholders.some(([, row, column]) => Number(row) >= rows.length || !names.has(column!)))
    return { ok: false as const, reason: 'placeholder' as const }
  const rest = text.replace(azimuth_placeholder, ' ')
  if (/[{}]/.test(rest)) return { ok: false as const, reason: 'placeholder' as const }
  for (const number of azimuth_numbers(rest)) if (!allowed.has(number)) return { ok: false as const, reason: 'number' as const }
  return { ok: true as const }
}

export function azimuth_format(value: string | number | null | undefined, column: azimuth_answer_column, language: type_azimuth_language) {
  if (value === null || value === undefined) return '—'
  if (typeof value !== 'number' || column.masked) return String(value)
  const number = new Intl.NumberFormat(azimuth_locale[language], { maximumFractionDigits: 2 }).format(value)
  return column.unit ? `${number} ${column.unit}` : number
}

export function azimuth_fill(text: string, rows: readonly azimuth_answer_row[], columns: readonly azimuth_answer_column[], language: type_azimuth_language) {
  const by_name = new Map(columns.map((column) => [column.name, column]))
  return text.replace(azimuth_placeholder, (_, row: string, name: string) => azimuth_format(rows[Number(row)]?.[name], by_name.get(name)!, language))
}

export function azimuth_source_line(title: string, row_count: number, truncated: boolean, language: type_azimuth_language) {
  return azimuth_text.source[language](title, row_count, truncated)
}

export function azimuth_template(title: string, rows: readonly azimuth_answer_row[], columns: readonly azimuth_answer_column[], language: type_azimuth_language) {
  const lines = rows.slice(0, azimuth_template_rows_max).map((row) =>
    columns
      .map((column) => {
        const value = azimuth_format(row[column.name], column, language)
        return typeof row[column.name] === 'number' && !column.masked ? `${column.name} ${value}` : value
      })
      .join(', '),
  )
  const more = rows.length > azimuth_template_rows_max ? '; …' : ''
  return `${title}${azimuth_text.colon[language]}${lines.join('; ')}${more}.`
}

export function azimuth_no_rows(filters: readonly azimuth_answer_filter[], language: type_azimuth_language) {
  const conditions = filters
    .map((filter) => {
      if (filter.op === 'in') return `${filter.column} in (${filter.value.join(', ')})`
      return `${filter.column} ${azimuth_op_sign[filter.op]} ${filter.value[0]}`
    })
    .join(', ')
  return azimuth_text.no_rows[language](conditions)
}

export function azimuth_not_sure_reason(code: type_azimuth_not_sure, language: type_azimuth_language) {
  return azimuth_not_sure_text[code][language]
}

export function azimuth_refusal_text(
  refusal: type_azimuth_refusal,
  language: type_azimuth_language,
  details: { view_title?: string | null; cap?: number; timeout?: boolean; hint?: string[]; clause_id?: string; reason?: string } = {},
) {
  if (refusal === 'gate_unconfigured') return azimuth_text.gate_unconfigured[language]()
  if (refusal === 'no_view') return azimuth_text.no_view[language]()
  if (refusal === 'no_grant') return azimuth_text.no_grant[language](details.view_title ?? null)
  if (refusal === 'cap') {
    const hint = (details.hint ?? []).slice(0, 2).join(azimuth_text.or[language])
    return details.timeout ? azimuth_text.cap_time[language](hint) : azimuth_text.cap[language](details.cap ?? azimuth_row_cap, hint)
  }
  if (refusal === 'pack_block') return azimuth_text.pack_block[language](details.clause_id ?? '')
  return azimuth_text.not_sure[language]((details.reason ?? azimuth_not_sure_reason('unclear', language)).replace(/[.\s]+$/u, ''))
}

export function azimuth_model_reason(reason: string | null | undefined, allowed: ReadonlySet<string>) {
  const plain = (reason ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
  if (plain.length < 3 || /[{}<>]/.test(plain)) return null
  for (const number of azimuth_numbers(plain)) if (!allowed.has(number)) return null
  return plain
}

export function azimuth_compose(...parts: string[]) {
  const text = parts.map((part) => part.trim()).filter(Boolean).join(' ')
  return text.length > azimuth_answer_max ? `${text.slice(0, azimuth_answer_max - 1)}…` : text
}
