// The caption languages a meeting can start with: the meeting's language menu (MeetControls.jsx)
// and the backend's list (PATCH /user/me).
export const CAPTION_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'French' },
  { code: 'ar', label: 'Arabic' },
  { code: 'ar-MA', label: 'Darija (Moroccan Arabic)' },
]

// The profile form as PATCH /user/me wants it: only what changed, names trimmed.
export function profileChanges(user, form) {
  const changes = {}
  const first = form.first.trim()
  const last = form.last.trim()
  if (first !== user.user_first_name) changes.user_first_name = first
  if (last !== user.user_last_name) changes.user_last_name = last
  if (form.language !== (user.user_language || 'en')) changes.user_language = form.language
  return changes
}

// Two letters for the avatar when there is no picture.
export function initials(user) {
  return `${user.user_first_name?.trim()?.[0] ?? ''}${user.user_last_name?.trim()?.[0] ?? ''}`.toUpperCase() || '?'
}
