import { parseArgs } from 'node:util'
import { create_database_client } from '@db/client.db'
import { service_azimuth_catalog, type azimuth_catalog_view_input } from '@module/main/azimuth/azimuth-catalog.service'

type azimuth_seed_input = {
  organization_id: number
  subject_type: 'department' | 'user'
  subject_id: number
  approved_by: number | null
}

const azimuth_seed_view: Omit<azimuth_catalog_view_input, 'organization_id' | 'status' | 'approved_by'> = {
  view_id: 'sales_by_city_quarter',
  title: { en: 'Sales by city and quarter', fr: 'Ventes par ville et trimestre', ar: 'المبيعات حسب المدينة والربع' },
  description: 'Sales in MAD for each city and quarter, from the demo warehouse',
  grain: 'one row per city and quarter',
  terms: ['sales', 'revenue', 'ventes', "chiffre d'affaires", 'مبيعات'],
  source: 'analytics.v_sales_by_city_quarter',
  columns: [
    { name: 'city', type: 'text', description: 'City of the sale', filterable: true, values: ['Casablanca', 'Rabat', 'Tanger', 'Marrakech'] },
    { name: 'quarter', type: 'quarter', description: 'Quarter written YYYY-Qn', filterable: true },
    { name: 'total_sales_mad', type: 'money', unit: 'MAD', description: 'Total sales in MAD' },
    { name: 'orders', type: 'number', description: 'Number of orders' },
    { name: 'top_client', type: 'text', description: 'Biggest client of the period', masked: true },
  ],
}

const service_azimuth_seed = {
  async create(database: ReturnType<typeof create_database_client>, input: azimuth_seed_input) {
    const organization = await database.main_db.organization.findFirst({ where: { organization_id: input.organization_id, deleted_at: null } })
    if (!organization) throw new Error(`Organization ${input.organization_id} was not found.`)
    if (input.subject_type === 'department') {
      const department = await database.main_db.department.findFirst({
        where: { department_id: input.subject_id, organization_id: input.organization_id, deleted_at: null },
      })
      if (!department) throw new Error(`Department ${input.subject_id} was not found in organization ${input.organization_id}.`)
    } else {
      const user = await database.main_db.user.findFirst({ where: { user_id: input.subject_id, deleted_at: null } })
      if (!user) throw new Error(`User ${input.subject_id} was not found.`)
    }

    const view_input: azimuth_catalog_view_input = { ...azimuth_seed_view, organization_id: input.organization_id, status: 'approved', approved_by: input.approved_by }
    const existing = await service_azimuth_catalog.find_by_uid(view_input.view_id, database)
    if (existing && existing.organization_id !== input.organization_id) {
      throw new Error(`The view ${view_input.view_id} already belongs to organization ${existing.organization_id}.`)
    }
    const view = existing
      ? await service_azimuth_catalog.update_view(existing.azimuth_view_id, view_input, database)
      : await service_azimuth_catalog.create_view(view_input, database)
    const grant =
      (await service_azimuth_catalog.find_grant_row(view.azimuth_view_id, input.subject_type, input.subject_id, database)) ??
      (await service_azimuth_catalog.create_grant(
        { azimuth_view_id: view.azimuth_view_id, subject_type: input.subject_type, subject_id: input.subject_id, granted_by: input.approved_by },
        database,
      ))
    return { view, grant, created: !existing }
  },
}

const usage = 'bun run azimuth:seed --organization <id> (--department <id> | --user <id>) [--approved-by <user_id>]'
const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    organization: { type: 'string' },
    department: { type: 'string' },
    user: { type: 'string' },
    'approved-by': { type: 'string' },
  },
})

const id = (value: string | undefined) => (value && /^[1-9][0-9]*$/.test(value) ? Number(value) : null)
const organization_id = id(values.organization)
const department_id = id(values.department)
const user_id = id(values.user)
if (!process.env.TURSODB_URL) throw new Error('Set TURSODB_URL in .env first.')
if (!organization_id || Boolean(department_id) === Boolean(user_id)) {
  console.error(`Usage: ${usage}`)
  process.exit(1)
}
if (values['approved-by'] !== undefined && !id(values['approved-by'])) {
  console.error(`Usage: ${usage}`)
  process.exit(1)
}

const database = create_database_client()
try {
  const { view, grant, created } = await service_azimuth_seed.create(database, {
    organization_id,
    subject_type: department_id ? 'department' : 'user',
    subject_id: (department_id ?? user_id)!,
    approved_by: id(values['approved-by']),
  })
  console.log(`${created ? 'Created' : 'Updated'} view ${view.azimuth_view_uid} (version ${view.azimuth_view_version}, ${view.azimuth_view_status}) from ${view.azimuth_view_source}`)
  console.log(`Grant ${grant.azimuth_grant_uid}: ${grant.azimuth_grant_subject_type} ${grant.azimuth_grant_subject_id}`)
} finally {
  await database.close()
}
