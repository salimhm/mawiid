import { defineConfig, env } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/.generated-postgres/schema.prisma',
  migrations: { path: 'prisma/postgres/migrations' },
  datasource: { url: env('DATABASE_URL') },
})
