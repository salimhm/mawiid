import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import type { ToolExecuteOptions } from '@voltagent/core'
import { create_azimuth_fixture } from '@db/test-azimuth.db'
import { ai_broker } from '@ai/broker.ai'
import type { type_ai_profile } from '@ai/profile.ai'
import { service_azimuth_catalog } from '@module/main/azimuth/azimuth-catalog.service'
import { ai_tool_context_map } from '@agents/tools/utils'
import { tool_catalog_describe_view, tool_catalog_list_views } from '@agents/tools/azimuth_tool/catalog.tool'

let fixture: Awaited<ReturnType<typeof create_azimuth_fixture>>

beforeAll(async () => {
  fixture = await create_azimuth_fixture()
})

afterAll(async () => {
  await fixture.close()
})

const options = (user_id: number | null, profile: type_ai_profile = 'azimuth_planner') =>
  ({ context: ai_tool_context_map({ profile, user_id, scope: { vault: fixture.vault, room: fixture.room, database: fixture.database } }) }) as ToolExecuteOptions

const listed = async (user_id: number | null) =>
  ((await tool_catalog_list_views.execute!({}, options(user_id))) as { views: { view_id: string }[] }).views.map((view) => view.view_id)

describe('catalog tools', () => {
  test('list_views gives only the approved views the asker is granted, by department of the same organization', async () => {
    expect(await listed(fixture.users.asker)).toEqual(['sales_by_city_quarter'])
    expect(await listed(fixture.users.other)).toEqual(['payroll_by_department'])
    expect(await listed(fixture.users.outsider)).toEqual([])
    expect(await listed(null)).toEqual([])
  })

  test('a grant to one user works too', async () => {
    const view = (await service_azimuth_catalog.find_by_uid('payroll_by_department', fixture.database))!
    const grant = await service_azimuth_catalog.create_grant({ azimuth_view_id: view.azimuth_view_id, subject_type: 'user', subject_id: fixture.users.outsider, granted_by: null }, fixture.database)
    expect(await listed(fixture.users.outsider)).toEqual(['payroll_by_department'])
    await fixture.main_db.azimuthGrant.update({ where: { azimuth_grant_id: grant.azimuth_grant_id }, data: { deleted_at: new Date() } })
    expect(await listed(fixture.users.outsider)).toEqual([])
  })

  test('describe_view gives the columns without their source, and not-found for a view the asker cannot read', async () => {
    const described = (await tool_catalog_describe_view.execute!({ view_id: 'sales_by_city_quarter' }, options(fixture.users.asker))) as {
      success: boolean
      view: { grain: string; columns: Record<string, unknown>[] }
    }
    expect(described.success).toBe(true)
    expect(described.view.grain).toBe('one row per city and quarter')
    expect(described.view.columns.map((column) => column.name)).toEqual(['city', 'quarter', 'total_sales_mad', 'orders', 'top_client'])
    expect(described.view.columns[0]).toMatchObject({ type: 'text', filterable: true, values: ['Casablanca', 'Rabat', 'Tanger', 'Marrakech'] })
    expect(JSON.stringify(described)).not.toContain('v_sales_by_city_quarter')
    expect(await tool_catalog_describe_view.execute!({ view_id: 'payroll_by_department' }, options(fixture.users.asker))).toEqual({ success: false, error: 'not-found' })
    expect(await tool_catalog_describe_view.execute!({ view_id: 'sales_draft' }, options(fixture.users.asker))).toEqual({ success: false, error: 'not-found' })
  })

  test('the Tool Broker denies the catalog to other profiles, and every call is audited', async () => {
    expect(await tool_catalog_list_views.execute!({}, options(fixture.users.asker, 'anis_voice'))).toEqual({ success: false, error: 'tool-denied' })
    const rows = await fixture.vault.audit.findMany({ where: { room_id: fixture.room.room_id } })
    expect(rows.some((row) => row.audit_action === 'ai.tool.denied' && (row.audit_metadata as { tool: string }).tool === 'catalog_list_views')).toBe(true)
    expect(rows.filter((row) => row.audit_action === 'ai.tool.call').length).toBeGreaterThan(5)
    expect(ai_broker.tools('azimuth_planner').map((tool) => tool.name)).toEqual(['catalog_list_views', 'catalog_describe_view'])
  })
})
