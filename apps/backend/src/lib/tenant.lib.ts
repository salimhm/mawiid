import { lib_error } from '@lib/error.lib'

// The customer company this install serves (guideline §8.4: one Sovereign install is one
// tenant). Written on every AI record. Missing outside dev: a hard stop.
export function lib_tenant_id() {
  const tenant_id = (process.env.INSTALL_TENANT_ID ?? process.env.MAWIID_TENANT_ID)?.trim()
  if (tenant_id) return tenant_id
  if (process.env.ENV === 'dev') return 'dev'
  throw lib_error.tenant_missing
}
