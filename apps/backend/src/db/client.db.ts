import { PrismaLibSql } from '@prisma/adapter-libsql';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient as MainClient } from '@db/generated/main/client.ts';
import { PrismaClient as TenantClient } from '@db/generated/tenant/client.ts';
import { PrismaClient as PostgresMainClient } from '@db/generated/postgres-main/client.ts';
import { PrismaClient as PostgresTenantClient } from '@db/generated/postgres-tenant/client.ts';

export const postgres_vault_location = 'postgres:pilot';

export function create_database_client() {
  const connection_string = process.env.DATABASE_URL?.trim();
  if (connection_string) {
    const adapter = () => new PrismaPg({ connectionString: connection_string });
    const main_db = new PostgresMainClient({ adapter: adapter() }) as unknown as MainClient;
    const tenant_db = new PostgresTenantClient({ adapter: adapter() }) as unknown as TenantClient;

    function vault_db(location: string) {
      if (location !== postgres_vault_location) throw new Error('Vault does not belong to the pilot database');
      return tenant_db;
    }

    async function close() {
      await Promise.all([main_db.$disconnect(), tenant_db.$disconnect()]);
    }

    return { main_db, vault_db, close, shared_vault: true };
  }
  const main_db = new MainClient({
    adapter: new PrismaLibSql({
      url: process.env.TURSODB_URL!,
      authToken: process.env.TURSODB_TOKEN!,
    }),
  });
  const max_cached_tenants = Number(process.env.DB_MAX_CACHED_TENANTS) || 100;
  const vault_cache = new Map<string, TenantClient>();

  function vault_db(url: string) {
    let db = vault_cache.get(url);
    if (db) {
      vault_cache.delete(url);
    } else {
      db = new TenantClient({
        adapter: new PrismaLibSql({
          url,
          authToken: process.env.TURSODB_GROUP_TOKEN!,
        }),
      });
    }
    vault_cache.set(url, db);
    if (vault_cache.size > max_cached_tenants) {
      const [old_url, old_db] = vault_cache.entries().next().value!;
      vault_cache.delete(old_url);
      void old_db.$disconnect().catch(() => {
        console.error('Could not close an evicted tenant database client');
      });
    }
    return db;
  }

  async function close() {
    const client = [main_db, ...vault_cache.values()];
    vault_cache.clear();
    await Promise.all(client.map((db) => db.$disconnect()));
  }

  return { main_db, vault_db, close, shared_vault: false };
}
