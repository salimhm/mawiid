import '@lib/env.lib';
import { Elysia } from 'elysia';
import { openapi } from '@elysiajs/openapi';
import { create_database_client } from '@db/client.db';
import { create_redis_client } from '@storage/redis.storage';
import { lib_middleware_error } from '@lib/middleware.lib';
import { lib_metrics } from '@lib/metrics.lib';
import { controller_auth } from '@module/main/auth/auth.controller';
import { controller_message } from '@module/main/message/message.controller';
import { controller_audit } from '@module/main/participants/audit.controller';
import { controller_event } from '@module/main/participants/event.controller';
import { controller_participant } from '@module/main/participants/participant.controller';
import { controller_room } from '@module/main/participants/room.controller';
import { controller_room_member } from '@module/main/participants/room-member.controller';
import { controller_webhook } from '@module/main/participants/webhook.controller';
import { controller_presence } from '@module/main/presence/presence.controller';
import { service_presence } from '@module/main/presence/presence.service';
import { controller_transcript } from '@module/main/transcript/transcript.controller';
import { controller_feedback } from '@module/main/feedback/feedback.controller';
import { controller_worker } from '@module/main/worker/worker.controller';
import { service_worker } from '@module/main/worker/worker.service';
import { controller_user } from '@module/main/user/user.controller';
import { controller_room as controller_tenant_room } from '@module/tenant/room/room.controller';
import { controller_anis } from '@module/tenant/anis/anis.controller';
import { controller_adel } from '@module/tenant/adel/adel.controller';
import { controller_azimuth } from '@module/tenant/azimuth/azimuth.controller';
import { cors } from '@elysia/cors';

if (import.meta.main) {
  try {
    const database = create_database_client();
    const redis = create_redis_client();
    const port = Number(process.env.BACKEND_PORT) || 3000;
    const app = new Elysia()
      .use(openapi())
      .use(cors({ origin: '*' }))
      .decorate('database', database)
      .decorate('redis', redis)
      .use(lib_metrics)
      .use(lib_middleware_error)
      .use(controller_auth)
      .use(controller_participant)
      .use(controller_tenant_room)
      .use(controller_room)
      .use(controller_room_member)
      .use(controller_audit)
      .use(controller_event)
      .use(controller_webhook)
      .use(controller_message)
      .use(controller_presence)
      .use(controller_transcript)
      .use(controller_worker)
      .use(controller_feedback)
      .use(controller_user)
      .use(controller_anis)
      .use(controller_adel)
      .use(controller_azimuth)
      .onStop(async () => {
        stop_presence();
        stop_worker_monitor();
        redis.close();
        await database.close();
      })
      .listen(port)
      .get('/health', () => {
        return { message: 'hello world' };
      });
    const stop_worker_monitor = service_worker.monitor(redis);
    const stop_presence = await service_presence.start(
      app.server!,
      database,
      redis,
    );

    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      // Open connections can keep stop() waiting, and nothing else ends the process.
      setTimeout(() => process.exit(1), 5000);
      void app
        .stop()
        .catch(() => {
          console.error('Backend shutdown failed');
          process.exitCode = 1;
        })
        .finally(() => process.exit());
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    console.log(
      `${process.env.APP_NAME || 'mawiid'} listening on port ${port}`,
    );
  } catch {
    console.error('Backend startup failed');
    process.exitCode = 1;
  }
}
