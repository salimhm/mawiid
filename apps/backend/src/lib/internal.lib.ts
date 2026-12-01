import { createHash, timingSafeEqual } from 'node:crypto'

function internal_digest(value: string) {
  return createHash('sha256').update(value).digest()
}

// Service-to-service calls (the AI worker) send `Authorization: Bearer <INTERNAL_SERVICE_TOKEN>`.
// Compared in constant time; when the token is not set, every call is refused.
export function lib_internal_authorized(authorization: string | undefined) {
  const token = process.env.INTERNAL_SERVICE_TOKEN
  const [scheme, value] = authorization?.split(' ') ?? []
  if (!token || scheme !== 'Bearer' || !value) return false
  return timingSafeEqual(internal_digest(value), internal_digest(token))
}
