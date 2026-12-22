const day_ms = 24 * 60 * 60 * 1000

// How long a meeting and its audit rows are kept (MAWIID-AI-BOOK §8: 90 and 365 days). A value
// that is not a whole number of days from 1 up is ignored: a typo must not delete meetings early.
function retention_days(value: string | undefined, fallback: number) {
  const days = Number(value)
  return value?.trim() && Number.isInteger(days) && days >= 1 ? days : fallback
}

export function lib_retention(env: Record<string, string | undefined> = process.env) {
  const meeting_days = retention_days(env.RETENTION_MEETING_DAYS, 90)
  // The audit outlives the meeting it is about.
  return { meeting_days, audit_days: Math.max(meeting_days, retention_days(env.RETENTION_AUDIT_DAYS, 365)) }
}

export function lib_retention_cutoff(now: Date, days: number) {
  return new Date(now.getTime() - days * day_ms)
}

// The day a meeting's content is deleted, counted from its end. Null while it has not ended.
export function lib_meeting_expires_at(room_closed_at: Date | null) {
  return room_closed_at ? new Date(room_closed_at.getTime() + lib_retention().meeting_days * day_ms) : null
}
