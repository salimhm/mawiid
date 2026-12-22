import type { ToolExecuteOptions } from '@voltagent/core'
import type { create_database_client } from '@db/client.db'
import { ai_broker } from '@ai/broker.ai'
import { ai_tool_context_map, type ai_tool_context } from '@agents/tools/utils'
import { service_azimuth_catalog, type azimuth_catalog_view } from '@module/main/azimuth/azimuth-catalog.service'
import type { type_azimuth_column_type, type_azimuth_language, type_azimuth_view_title } from '@agents/constant/types'

export type azimuth_catalog_entry = {
  view_id: string
  title: type_azimuth_view_title
  description: string
  grain: string
  columns: {
    name: string
    type: type_azimuth_column_type
    unit: string | null
    description: string
    masked: boolean
    filterable: boolean
    values: string[] | null
  }[]
}

type azimuth_listed = { success?: boolean; views?: { view_id: string; title: type_azimuth_view_title; description: string; grain: string }[] }
type azimuth_described = { success?: boolean; view?: { view_id: string; grain: string; columns: azimuth_catalog_entry['columns'] } }

const azimuth_catalog_views_max = 12
const azimuth_catalog_ttl_ms = 60_000

let azimuth_approved_cache: { at: number; database: unknown; views: azimuth_catalog_view[] } | null = null

export async function azimuth_catalog_read(context: Omit<ai_tool_context, 'profile'>): Promise<azimuth_catalog_entry[]> {
  const [list, describe] = ai_broker.tools('azimuth_planner')
  const options = { context: ai_tool_context_map({ ...context, profile: 'azimuth_planner' }) } as ToolExecuteOptions
  const listed = (await list?.execute?.({}, options)) as azimuth_listed | undefined
  if (!listed?.success) return []
  const views: azimuth_catalog_entry[] = []
  for (const view of (listed.views ?? []).slice(0, azimuth_catalog_views_max)) {
    const described = (await describe?.execute?.({ view_id: view.view_id }, options)) as azimuth_described | undefined
    if (!described?.success || !described.view) continue
    views.push({ view_id: view.view_id, title: view.title, description: view.description, grain: described.view.grain, columns: described.view.columns })
  }
  return views
}

export async function azimuth_catalog_approved(database: ReturnType<typeof create_database_client>) {
  const now = Date.now()
  if (azimuth_approved_cache && azimuth_approved_cache.database === database && now - azimuth_approved_cache.at < azimuth_catalog_ttl_ms)
    return azimuth_approved_cache.views
  const views = await service_azimuth_catalog.find_approved(database)
  azimuth_approved_cache = { at: now, database, views }
  return views
}

export function azimuth_catalog_forget() {
  azimuth_approved_cache = null
}

export async function azimuth_catalog_terms(database: ReturnType<typeof create_database_client> | undefined) {
  if (!database) return []
  try {
    return (await azimuth_catalog_approved(database)).flatMap((view) => view.terms)
  } catch {
    return []
  }
}

export function azimuth_view_title(title: type_azimuth_view_title, language: type_azimuth_language) {
  return title[language] ?? title.en
}
