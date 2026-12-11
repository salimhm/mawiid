import type { type_azimuth_filter_op } from '@agents/constant/types'
import type { azimuth_catalog_view } from '@module/main/azimuth/azimuth-catalog.service'
import type { warehouse_value } from '@storage/warehouse.storage'

export type gate_plan = {
  view_id: string
  columns: string[]
  filters: { column: string; op: type_azimuth_filter_op; value: (string | number)[] }[]
  order_by: { column: string; direction: 'asc' | 'desc' } | null
  limit: number
  purpose: string
}

export type gate_compiled = { text: string; params: warehouse_value[]; fetch: number }

const gate_identifier = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/

const gate_operator: Record<Exclude<type_azimuth_filter_op, 'in' | 'between'>, string> = {
  eq: '=',
  ne: '<>',
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
}

function gate_quote(name: string) {
  if (!gate_identifier.test(name)) throw new Error('gate: not a catalog identifier')
  return `"${name}"`
}

export const service_gate_compile = {
  compile(plan: gate_plan, view: azimuth_catalog_view, fetch: number): gate_compiled {
    if (!Number.isInteger(fetch) || fetch < 1) throw new Error('gate: the fetch size must be a positive integer')
    const columns = new Map(view.columns.map((column) => [column.name, column]))
    const source = (name: string) => {
      const column = columns.get(name)
      if (!column) throw new Error('gate: not a catalog column')
      return gate_quote(column.source)
    }
    const params: warehouse_value[] = []
    const bind = (value: string | number) => {
      params.push(value)
      return `$${params.length}`
    }
    const select = plan.columns
      .map((name) => {
        const column = source(name)
        return column === gate_quote(name) ? column : `${column} AS ${gate_quote(name)}`
      })
      .join(', ')
    const from = view.source.split('.').map(gate_quote).join('.')
    const where = plan.filters.map((filter) => {
      const column = source(filter.column)
      if (filter.op === 'in') return `${column} IN (${filter.value.map(bind).join(', ')})`
      if (filter.op === 'between') return `${column} BETWEEN ${bind(filter.value[0]!)} AND ${bind(filter.value[1]!)}`
      return `${column} ${gate_operator[filter.op]} ${bind(filter.value[0]!)}`
    })
    const order = plan.order_by ? ` ORDER BY ${source(plan.order_by.column)} ${plan.order_by.direction === 'desc' ? 'DESC' : 'ASC'}` : ''
    const text = `SELECT ${select} FROM ${from}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}${order} LIMIT ${fetch}`
    return { text, params, fetch }
  },
}
