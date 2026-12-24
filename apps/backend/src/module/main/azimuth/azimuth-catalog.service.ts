import { z } from 'zod'
import type { create_database_client } from '@db/client.db'
import type { AzimuthView } from '@db/generated/main/client.ts'
import {
  schema_azimuth_column,
  schema_azimuth_view_source,
  schema_azimuth_view_terms,
  schema_azimuth_view_title,
  type type_azimuth_column,
  type type_azimuth_view_title,
} from '@agents/constant/types'

type database_client = ReturnType<typeof create_database_client>

export type azimuth_catalog_view = {
  azimuth_view_id: number
  view_id: string
  organization_id: number
  title: type_azimuth_view_title
  description: string
  grain: string
  terms: string[]
  source: string
  columns: type_azimuth_column[]
  version: number
}

export type azimuth_catalog_granted_view = azimuth_catalog_view & { grant_id: string }

export type azimuth_catalog_view_input = {
  view_id: string
  organization_id: number
  title: type_azimuth_view_title
  description: string
  grain: string
  terms: string[]
  source: string
  columns: z.input<typeof schema_azimuth_column>[]
  status: 'draft' | 'approved'
  approved_by: number | null
}

const schema_azimuth_columns = z
  .array(schema_azimuth_column)
  .min(1)
  .max(60)
  .refine((columns) => new Set(columns.map((column) => column.name)).size === columns.length, { message: 'column names must be unique' })

const live_view = { deleted_at: null, azimuth_view_status: 'approved' }

function catalog_parse(row: AzimuthView): azimuth_catalog_view | null {
  const title = schema_azimuth_view_title.safeParse(row.azimuth_view_title)
  const columns = schema_azimuth_columns.safeParse(row.azimuth_view_columns)
  const terms = schema_azimuth_view_terms.safeParse(row.azimuth_view_terms)
  const source = schema_azimuth_view_source.safeParse(row.azimuth_view_source)
  if (!title.success || !columns.success || !terms.success || !source.success) {
    console.error('Azimuth catalog: view not usable', row.azimuth_view_uid)
    return null
  }
  return {
    azimuth_view_id: row.azimuth_view_id,
    view_id: row.azimuth_view_uid,
    organization_id: row.organization_id,
    title: title.data,
    description: row.azimuth_view_description,
    grain: row.azimuth_view_grain,
    terms: terms.data,
    source: source.data,
    columns: columns.data.map((column) => ({ ...column, source: column.source ?? column.name })),
    version: row.azimuth_view_version,
  }
}

async function catalog_departments(user_id: number, database: database_client) {
  const members = await database.main_db.member.findMany({
    where: { user_id, deleted_at: null, department: { deleted_at: null } },
    select: { department_id: true, department: { select: { organization_id: true } } },
  })
  return new Map(members.map((member) => [member.department_id, member.department.organization_id]))
}

export const service_azimuth_catalog = {
  parse: catalog_parse,

  async find_granted(user_id: number, database: database_client): Promise<azimuth_catalog_granted_view[]> {
    const departments = await catalog_departments(user_id, database)
    const grants = await database.main_db.azimuthGrant.findMany({
      where: {
        deleted_at: null,
        azimuth_view: live_view,
        OR: [
          { azimuth_grant_subject_type: 'user', azimuth_grant_subject_id: user_id },
          { azimuth_grant_subject_type: 'department', azimuth_grant_subject_id: { in: [...departments.keys()] } },
        ],
      },
      include: { azimuth_view: true },
      orderBy: { azimuth_grant_id: 'asc' },
    })
    const granted = new Map<number, azimuth_catalog_granted_view>()
    for (const grant of grants) {
      const by_department = grant.azimuth_grant_subject_type === 'department'
      if (by_department && departments.get(grant.azimuth_grant_subject_id) !== grant.azimuth_view.organization_id) continue
      const existing = granted.get(grant.azimuth_view_id)
      if (existing && by_department) continue
      const view = catalog_parse(grant.azimuth_view)
      if (view) granted.set(grant.azimuth_view_id, { ...view, grant_id: grant.azimuth_grant_uid })
    }
    return [...granted.values()].sort((a, b) => a.view_id.localeCompare(b.view_id))
  },

  async find_view(view_id: string, database: database_client) {
    const row = await database.main_db.azimuthView.findFirst({ where: { azimuth_view_uid: view_id, ...live_view } })
    return row ? catalog_parse(row) : null
  },

  async find_grant(view: azimuth_catalog_view, user_id: number, database: database_client) {
    const granted = await service_azimuth_catalog.find_granted(user_id, database)
    return granted.find((entry) => entry.azimuth_view_id === view.azimuth_view_id)?.grant_id ?? null
  },

  async find_approved(database: database_client) {
    const rows = await database.main_db.azimuthView.findMany({ where: live_view, orderBy: { azimuth_view_uid: 'asc' } })
    return rows.map(catalog_parse).filter((view): view is azimuth_catalog_view => view !== null)
  },

  async find_by_uid(view_id: string, database: database_client) {
    return await database.main_db.azimuthView.findFirst({ where: { azimuth_view_uid: view_id, deleted_at: null } })
  },

  async create_view(input: azimuth_catalog_view_input, database: database_client) {
    return await database.main_db.azimuthView.create({ data: catalog_view_data(input) })
  },

  async update_view(azimuth_view_id: number, input: azimuth_catalog_view_input, database: database_client) {
    return await database.main_db.azimuthView.update({
      where: { azimuth_view_id },
      data: { ...catalog_view_data(input), azimuth_view_version: { increment: 1 } },
    })
  },

  async find_grant_row(azimuth_view_id: number, subject_type: 'department' | 'user', subject_id: number, database: database_client) {
    return await database.main_db.azimuthGrant.findFirst({
      where: { azimuth_view_id, azimuth_grant_subject_type: subject_type, azimuth_grant_subject_id: subject_id, deleted_at: null },
    })
  },

  async create_grant(
    input: { azimuth_view_id: number; subject_type: 'department' | 'user'; subject_id: number; granted_by: number | null },
    database: database_client,
  ) {
    return await database.main_db.azimuthGrant.create({
      data: {
        azimuth_grant_uid: `grant_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
        azimuth_view_id: input.azimuth_view_id,
        azimuth_grant_subject_type: input.subject_type,
        azimuth_grant_subject_id: input.subject_id,
        azimuth_grant_granted_by: input.granted_by,
      },
    })
  },
}

function catalog_view_data(input: azimuth_catalog_view_input) {
  const columns = schema_azimuth_columns.parse(input.columns)
  return {
    azimuth_view_uid: input.view_id,
    organization_id: input.organization_id,
    azimuth_view_title: schema_azimuth_view_title.parse(input.title),
    azimuth_view_description: input.description,
    azimuth_view_grain: input.grain,
    azimuth_view_terms: schema_azimuth_view_terms.parse(input.terms),
    azimuth_view_source: schema_azimuth_view_source.parse(input.source),
    azimuth_view_columns: columns,
    azimuth_view_status: input.status,
    azimuth_view_approved_by: input.approved_by,
  }
}
