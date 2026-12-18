import { describe, expect, test } from 'bun:test'
import {
  azimuth_compose,
  azimuth_figure_check,
  azimuth_fill,
  azimuth_language,
  azimuth_model_reason,
  azimuth_no_rows,
  azimuth_numbers,
  azimuth_refusal_text,
  azimuth_source_line,
  azimuth_template,
} from '@agents/azimuth/answer/answer.ai'

const columns = [
  { name: 'city', type: 'text', unit: null, masked: false },
  { name: 'quarter', type: 'quarter', unit: null, masked: false },
  { name: 'total_sales_mad', type: 'money', unit: 'MAD', masked: false },
  { name: 'top_client', type: 'text', unit: null, masked: true },
]
const rows = [{ city: 'Casablanca', quarter: '2026-Q3', total_sales_mad: 4812300, top_client: 'top_client_3f2a9c' }]
const plain = (text: string) => text.replace(/[  ]/g, ' ')

describe('figure check', () => {
  const allowed = azimuth_numbers('Combien a vendu Casablanca au T3 ?', '2026-Q3', 'Casablanca')

  test('a sentence with placeholders and the question numbers passes', () => {
    expect(azimuth_figure_check('Au T3 2026, Casablanca a vendu {r0.total_sales_mad}.', rows, columns, allowed)).toEqual({ ok: true })
  })

  test('a figure the model typed is rejected, in Latin or Arabic-Indic digits', () => {
    expect(azimuth_figure_check('Casablanca a vendu 5 000 000 MAD, soit {r0.total_sales_mad}.', rows, columns, allowed)).toEqual({ ok: false, reason: 'number' })
    expect(azimuth_figure_check('باعت الدار البيضاء ٥٠٠٠ {r0.total_sales_mad}', rows, columns, allowed)).toEqual({ ok: false, reason: 'number' })
    expect(azimuth_figure_check('في الربع ٣ باعت الدار البيضاء {r0.total_sales_mad}', rows, columns, allowed)).toEqual({ ok: true })
  })

  test('a placeholder to a missing row or column, or no placeholder at all, is rejected', () => {
    expect(azimuth_figure_check('{r1.total_sales_mad}', rows, columns, allowed)).toEqual({ ok: false, reason: 'placeholder' })
    expect(azimuth_figure_check('{r0.salary}', rows, columns, allowed)).toEqual({ ok: false, reason: 'placeholder' })
    expect(azimuth_figure_check('Casablanca sold a lot.', rows, columns, allowed)).toEqual({ ok: false, reason: 'no_placeholder' })
  })
})

describe('fill and source', () => {
  test('values are formatted for the language, with the unit, and masked values stay pseudonyms', () => {
    expect(plain(azimuth_fill('Au T3, Casablanca a vendu {r0.total_sales_mad} ({r0.top_client}).', rows, columns, 'fr'))).toBe(
      'Au T3, Casablanca a vendu 4 812 300 MAD (top_client_3f2a9c).',
    )
    expect(azimuth_fill('Casablanca sold {r0.total_sales_mad}.', rows, columns, 'en')).toBe('Casablanca sold 4,812,300 MAD.')
  })

  test('the source line names the view and the row count in the answer language', () => {
    expect(azimuth_source_line('Ventes par ville et trimestre', 1, false, 'fr')).toBe('Source : Ventes par ville et trimestre · 1 ligne.')
    expect(azimuth_source_line('Sales by city and quarter', 3, true, 'en')).toBe('Source: Sales by city and quarter · top 3 rows.')
    expect(azimuth_source_line('المبيعات', 2, false, 'ar')).toBe('المصدر: المبيعات · 2 صفوف.')
  })

  test('the template gives the same figures as a plain sentence', () => {
    expect(plain(azimuth_template('Ventes par ville et trimestre', rows, columns.slice(0, 3), 'fr'))).toBe(
      'Ventes par ville et trimestre : Casablanca, 2026-Q3, total_sales_mad 4 812 300 MAD.',
    )
  })

  test('zero rows give a fixed sentence with the conditions, never "zero sales"', () => {
    const filters = [
      { column: 'city', op: 'eq' as const, value: ['Casablanca'] },
      { column: 'quarter', op: 'eq' as const, value: ['2026-Q3'] },
    ]
    expect(azimuth_no_rows(filters, 'en')).toBe('No row matches: city = Casablanca, quarter = 2026-Q3.')
    expect(azimuth_no_rows([], 'fr')).toBe('La vue ne contient aucune ligne.')
  })

  test('the answer is capped', () => {
    expect(azimuth_compose('a'.repeat(2000), 'Source: x').length).toBe(1200)
  })
})

describe('refusals', () => {
  test('fixed sentences, in the asker language', () => {
    expect(azimuth_refusal_text('no_view', 'en')).toBe("No approved view answers this question. I don't estimate figures from the meeting.")
    expect(azimuth_refusal_text('no_grant', 'en', { view_title: 'Payroll by department' })).toBe('You don\'t have access to "Payroll by department". Ask your administrator.')
    expect(azimuth_refusal_text('cap', 'en', { cap: 200, hint: ['city', 'quarter'] })).toBe(
      'This returns more than 200 rows. Narrow the question, for example by city or quarter.',
    )
    expect(azimuth_refusal_text('cap', 'en', { hint: ['city'] })).toBe('This returns more than 50 rows. Narrow the question, for example by city.')
    expect(azimuth_refusal_text('cap', 'en', { timeout: true, hint: ['city'] })).toBe('This query takes too long to run. Narrow the question, for example by city.')
    expect(azimuth_refusal_text('gate_unconfigured', 'en')).toBe("Azimuth is not connected to company data yet. I don't estimate figures from the meeting.")
    expect(azimuth_refusal_text('gate_unconfigured', 'ar')).not.toMatch(/\d/)
    expect(azimuth_refusal_text('pack_block', 'en', { clause_id: 'gdpr.art9.health' })).toBe('The loaded compliance pack blocks this data (clause gdpr.art9.health).')
    expect(azimuth_refusal_text('not_sure', 'fr', { reason: 'la question ne dit pas quelle ville.' })).toBe('Je ne suis pas sûr : la question ne dit pas quelle ville.')
    expect(azimuth_refusal_text('no_view', 'ar')).toContain('لا يوجد عرض بيانات معتمد')
  })

  test('a reason written by the model is dropped when it carries a number the question does not', () => {
    const allowed = azimuth_numbers('Combien au T3 ?')
    expect(azimuth_model_reason('quelle ville ?', allowed)).toBe('quelle ville ?')
    expect(azimuth_model_reason('les ventes étaient de 5000000', allowed)).toBeNull()
  })
})

describe('language', () => {
  test('Arabic script, then French or English words, then the hints', () => {
    expect(azimuth_language('شحال بعنا فكازا ف الربع الثالث؟')).toBe('ar')
    expect(azimuth_language('combien on a vendu à Casablanca au T3 ?')).toBe('fr')
    expect(azimuth_language('how much did we sell in Rabat?')).toBe('en')
    expect(azimuth_language('Casablanca T3 ?', ['fr-FR', 'en'])).toBe('fr')
    expect(azimuth_language('Casablanca T3 ?')).toBe('en')
  })
})
