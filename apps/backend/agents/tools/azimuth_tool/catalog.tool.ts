import { createTool } from '@voltagent/core'
import { service_azimuth_catalog } from '@module/main/azimuth/azimuth-catalog.service'
import { dto_tool_catalog } from '@agents/tools/azimuth_tool/catalog.dto.tool'
import { lib_tool_check_context } from '@agents/tools/utils'

export const tool_catalog_list_views = createTool({
  name: 'catalog_list_views',
  description: 'The approved data views the asker may read, each with its view_id, title, description and grain.',
  parameters: dto_tool_catalog.list_views,
  execute: async (_, options) => {
    const context = await lib_tool_check_context(options, 'catalog_list_views')
    if (!context.success) return context
    if (context.user_id === null) return { success: true, views: [] }
    const views = await service_azimuth_catalog.find_granted(context.user_id, context.scope.database)
    return {
      success: true,
      views: views.map((view) => ({ view_id: view.view_id, title: view.title, description: view.description, grain: view.grain })),
    }
  },
})

export const tool_catalog_describe_view = createTool({
  name: 'catalog_describe_view',
  description: 'The grain and the columns of one view the asker may read: name, type, unit, description, masked, filterable and allowed values.',
  parameters: dto_tool_catalog.describe_view,
  execute: async ({ view_id }, options) => {
    const context = await lib_tool_check_context(options, 'catalog_describe_view')
    if (!context.success) return context
    const views = context.user_id === null ? [] : await service_azimuth_catalog.find_granted(context.user_id, context.scope.database)
    const view = views.find((entry) => entry.view_id === view_id)
    if (!view) return { success: false, error: 'not-found' }
    return {
      success: true,
      view: {
        view_id: view.view_id,
        title: view.title,
        grain: view.grain,
        columns: view.columns.map((column) => ({
          name: column.name,
          type: column.type,
          unit: column.unit,
          description: column.description,
          masked: column.masked,
          filterable: column.filterable,
          values: column.values,
        })),
      },
    }
  },
})
