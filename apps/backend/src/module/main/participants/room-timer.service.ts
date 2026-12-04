import type { RedisClient } from 'bun';
import type { create_database_client } from '@db/client.db';
import type { Room } from '@db/generated/tenant/client.ts';
import type { lib_dto_payload } from '@lib/dto.lib';
import { lib_error } from '@lib/error.lib';
import {
  room_socket_event,
  type type_room_event_timer,
  type type_room_socket_envelope,
} from '@contracts/room';
import { service_event } from '@module/main/participants/event.service';
import { service_room_route } from '@module/main/participants/room-route.service';
import {
  service_room,
  type room_vault,
} from '@module/main/participants/room.service';

export type room_timer_live = {
  name: string;
  creationTime: bigint;
  creationTimeMs: bigint;
};

function room_timer_started_at(live: room_timer_live) {
  const started_ms =
    Number(live.creationTimeMs) || Number(live.creationTime) * 1000;
  return started_ms > 0 ? new Date(started_ms) : null;
}

export const service_room_timer = {
  data(
    room: Pick<Room, 'room_uid' | 'room_status' | 'room_started_at'>,
  ): type_room_event_timer {
    const started_at = room.room_started_at;
    const running = started_at !== null && room.room_status !== 'closed';
    return {
      room_uid: room.room_uid,
      room_started_at: started_at?.toISOString() ?? null,
      room_elapsed_ms: running
        ? Math.max(0, Date.now() - started_at.getTime())
        : null,
    };
  },

  async find(
    room_uid: string,
    payload: lib_dto_payload,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ): Promise<type_room_socket_envelope<type_room_event_timer>> {
    const { room } = await service_room.authorize(
      room_uid,
      payload,
      database,
      redis,
    );
    return service_event.envelope(
      room_socket_event.timer,
      service_room_timer.data(room),
    );
  },

  async update(
    vault: room_vault,
    room: Room,
    live: room_timer_live,
    redis: RedisClient,
  ): Promise<Room> {
    const room_started_at = room_timer_started_at(live);
    if (!room_started_at) return room;
    if (room.room_started_at && room.room_started_at >= room_started_at)
      return room;
    const { count } = await vault.room.updateMany({
      where: {
        room_id: room.room_id,
        OR: [
          { room_started_at: null },
          { room_started_at: { lt: room_started_at } },
        ],
      },
      data: { room_started_at },
    });
    const started = { ...room, room_started_at };
    if (count > 0) await service_room_timer.notify(vault, started, redis);
    return started;
  },

  async start(
    live: room_timer_live,
    database: ReturnType<typeof create_database_client>,
    redis: RedisClient,
  ) {
    let vault: room_vault;
    try {
      vault = await service_room_route.find(live.name, database, redis);
    } catch (error) {
      if (error === lib_error.room_not_found) return null;
      throw error;
    }
    const room = await vault.room.findFirst({
      where: { room_uid: live.name, deleted_at: null },
    });
    if (!room) return null;
    return await service_room_timer.update(vault, room, live, redis);
  },

  async notify(vault: room_vault, room: Room, redis: RedisClient) {
    const members = await vault.roomMember.findMany({
      where: {
        room_id: room.room_id,
        room_member_status: 'active',
        room_member_banned_at: null,
        deleted_at: null,
      },
      select: { user_id: true },
    });
    await service_event.publish(
      redis,
      members.map((member) => member.user_id),
      room_socket_event.timer,
      service_room_timer.data(room),
    );
  },
};
