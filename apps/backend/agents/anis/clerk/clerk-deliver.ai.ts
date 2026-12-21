import { lib_livekit_broadcast, lib_livekit_identity } from '@lib/livekit.lib'
import { room_topic, type type_room_event_anis_alert, type type_room_event_anis_items } from '@contracts/room'
import type { clerk_run_result } from '@agents/anis/clerk/clerk-room.ai'

// Sends what a Clerk run produced on mawiid.anis.v1: each goal card to everyone in the meeting
// (book §6: participants see Anis's goal card), and the point states to the host when they
// changed. A private agenda's go to its owner only. Everything is already saved in
// the vault, so a lost packet is not lost data: the panel reloads alerts and states with
// GET /anis/brief. A failure is logged, never thrown.
export const clerk_deliver = {
  events(room_uid: string, result: clerk_run_result) {
    if (!result.ran) return []
    const events: { identities: string[]; event: type_room_event_anis_alert | type_room_event_anis_items }[] = []
    for (const alert of result.alerts)
      events.push({
        identities: (result.alert_user_ids ?? [result.host_user_id]).map(lib_livekit_identity),
        event: {
          type: 'anis.alert',
          room_uid,
          anis_alert_id: alert.anis_alert_id,
          kind: alert.kind,
          severity: alert.severity,
          title: alert.title,
          text: alert.text,
          item_keys: alert.item_keys,
          goals: alert.goals,
          minutes_left: alert.minutes_left,
          created_at: alert.created_at.toISOString(),
        },
      })
    if (result.changed_items > 0)
      events.push({
        identities: [lib_livekit_identity(result.host_user_id)],
        event: { type: 'anis.items', room_uid, items: result.items },
      })
    // Private agendas: each owner gets their own alerts and point states, nobody else.
    for (const own of result.private ?? []) {
      const identities = [lib_livekit_identity(own.user_id)]
      for (const alert of own.alerts)
        events.push({
          identities,
          event: {
            type: 'anis.alert',
            room_uid,
            anis_alert_id: alert.anis_alert_id,
            kind: alert.kind,
            severity: alert.severity,
            title: alert.title,
            text: alert.text,
            item_keys: alert.item_keys,
            goals: alert.goals,
            minutes_left: alert.minutes_left,
            created_at: alert.created_at.toISOString(),
            private: true,
          },
        })
      if (own.changed_items > 0) events.push({ identities, event: { type: 'anis.items', room_uid, items: own.items, private: true } })
    }
    return events
  },

  async send(room_uid: string, result: clerk_run_result) {
    let sent = 0
    for (const { identities, event } of clerk_deliver.events(room_uid, result)) {
      try {
        await lib_livekit_broadcast(room_uid, room_topic.anis, event, identities)
        sent++
      } catch (error) {
        console.error('Could not send on mawiid.anis.v1', room_uid, event.type, error)
      }
    }
    return sent
  },
}
