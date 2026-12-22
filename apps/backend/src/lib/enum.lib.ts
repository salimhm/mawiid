export const enum_room_type = ['direct', 'group', 'webinar'] as const
export const enum_room_status = ['scheduled', 'open', 'live', 'closed'] as const
export const enum_room_visibility = ['private', 'department'] as const
export const enum_room_member_role = ['host', 'moderator', 'member', 'viewer'] as const
export const enum_room_member_status = ['invited', 'waiting', 'active', 'declined'] as const
export const enum_room_member_decision = ['active', 'declined'] as const
export const enum_participant_track_source = ['camera', 'microphone', 'screen_share', 'screen_share_audio'] as const
export const enum_vault_owner_type = ['user', 'department', 'organization'] as const
export const enum_presence_status = ['online', 'away', 'busy', 'offline'] as const
export const enum_feedback_tag = [
  'audio_quality',
  'video_quality',
  'connection_stability',
  'live_translation',
  'screen_sharing',
  'easy_to_use',
] as const
