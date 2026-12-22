import { mkdir } from 'node:fs/promises'

const output = 'prisma/.generated-postgres'
const parts = ['main', 'tenant'] as const
const schema = {
  main: await Bun.file('prisma/main/schema.prisma').text(),
  tenant: await Bun.file('prisma/tenant/schema.prisma').text(),
}
function postgres_schema(source: string) {
  return source.replace('provider = "sqlite"', 'provider = "postgresql"')
}

await mkdir(output, { recursive: true })
for (const part of parts) {
  const target = `${output}/${part}.prisma`
  await Bun.write(target, postgres_schema(schema[part]).replace(`generated/${part}"`, `generated/postgres-${part}"`))
  if (process.argv[2] === 'generate') {
    const prisma = Bun.spawn(['bun', 'x', 'prisma', 'generate', '--schema', target], { stdout: 'inherit', stderr: 'inherit' })
    if (await prisma.exited) process.exit(1)
  }
}
const tenant_models = schema.tenant.replace(/^[\s\S]*?datasource db \{[^}]*\}/, '').trim()
await Bun.write(`${output}/schema.prisma`, postgres_schema(`${schema.main}\n${tenant_models}`))
