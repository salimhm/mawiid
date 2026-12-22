import { z } from 'zod'

export const dto_tool_catalog = {
  list_views: z.object({}),
  describe_view: z.object({
    view_id: z.string().min(1).max(80).describe('A view_id returned by catalog_list_views'),
  }),
}
