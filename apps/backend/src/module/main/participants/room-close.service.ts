import type { RedisClient } from 'bun';
import type { create_database_client } from '@db/client.db';
import type { Room } from '@db/generated/tenant/client.ts';
import { lib_error } from '@lib/error.lib';
import { lib_room_presence_key, lib_room_stream_append, lib_room_transcript_sealed_at, lib_scribe_schedule } from '@lib/room-stream.lib';
import { room_stream_event } from '@contracts/room';
import { service_audit } from '@module/main/participants/audit.service';
import { service_room_route } from '@module/main/participants/room-route.service';
import { service_room_timer } from '@module/main/participants/room-timer.service';
import type { room_vault } from '@module/main/participants/room.service';

const room_close_event_ttl_seconds = 2 * 24 * 60 * 60;

export const service_room_close = {
  // Closes the room once: the first reason wins (webhook readme, room readme "finish").
  // Safe to run again on a LiveKit retry: the room.closed event is sent once per room.
  async finish(
    room_uid: string,
    reason: string,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<Room | null> {
    let vault: room_vault;
    try {
      vault = await service_room_route.find(room_uid, database, redis);
    } catch (error) {
      if (error === lib_error.room_not_found) return null;
      throw error;
    }
    const room = await vault.room.findFirst({ where: { room_uid, deleted_at: null } });
    if (!room) return null;

    let closed = room;
    if (room.room_status !== 'closed') {
      const room_closed_at = new Date();
      const [{ count }] = await vault.$transaction([
        vault.room.updateMany({
          where: { room_id: room.room_id, room_status: { not: 'closed' } },
          data: { room_status: 'closed', room_closed_at, room_close_reason: reason },
        }),
        vault.audit.create({
          data: service_audit.data(
            { room_id: room.room_id, room_uid, target_user_id: null, action: 'room.close', metadata: { reason } },
            null,
          ),
        }),
      ]);
      if (count > 0) {
        closed = { ...room, room_status: 'closed', room_closed_at, room_close_reason: reason };
        // Members still connected see the meeting clock stop. Not worth failing the close for.
        await service_room_timer
          .notify(vault, closed, redis)
          .catch((error) => console.error('Could not send the stopped timer', room_uid, error));
      } else {
        // Another close won the race: use what it wrote.
        closed = (await vault.room.findFirst({ where: { room_id: room.room_id } })) ?? room;
      }
    }

    await service_room_close.emit(closed, redis);
    // Nobody is in a closed room: the roster stops listing anyone as present.
    await redis.del(lib_room_presence_key(closed.room_uid));
    return closed;
  },

  // room.closed on the room stream, once per room. If the append fails, the marker is removed
  // and the error thrown, so the webhook's retry sends it again.
  async emit(room: Room, redis: RedisClient) {
    if (room.room_status !== 'closed' || !room.room_closed_at) return false;
    const marker = `room_close_event:${room.room_uid}`;
    const fresh = await redis.send('SET', [marker, '1', 'EX', String(room_close_event_ttl_seconds), 'NX']);
    if (!fresh) return false;
    const sealed_at = lib_room_transcript_sealed_at(room.room_closed_at);
    try {
      // Scribe drafts the recap once the transcript is sealed (guideline §6.1).
      await lib_scribe_schedule(redis, room.room_uid, sealed_at);
      await lib_room_stream_append(redis, room.room_uid, [
        {
          type: room_stream_event.room_closed,
          data: {
            room_uid: room.room_uid,
            room_close_reason: room.room_close_reason ?? 'empty',
            room_closed_at: room.room_closed_at.toISOString(),
            transcript_sealed_at: sealed_at.toISOString(),
          },
        },
      ]);
    } catch (error) {
      await redis.del(marker);
      throw error;
    }
    return true;
  },
};
