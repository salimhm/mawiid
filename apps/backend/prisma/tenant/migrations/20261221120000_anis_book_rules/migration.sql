-- How sure speech-to-text was of a phrase (0 to 1), when it says so.
ALTER TABLE "transcript" ADD COLUMN "transcript_confidence" REAL;

-- One goal_open alert per goal and meeting. Alerts saved before keep an empty goal id.
ALTER TABLE "anis_alert" ADD COLUMN "anis_alert_goal_id" TEXT NOT NULL DEFAULT '';
DROP INDEX "anis_alert_room_id_kind_idx";
CREATE UNIQUE INDEX "anis_alert_room_id_kind_goal_id_idx" ON "anis_alert"("room_id", "anis_alert_kind", "anis_alert_goal_id");

ALTER TABLE "anis_private_alert" ADD COLUMN "anis_private_alert_goal_id" TEXT NOT NULL DEFAULT '';
DROP INDEX "anis_private_alert_room_id_user_id_kind_idx";
CREATE UNIQUE INDEX "anis_private_alert_room_id_user_id_kind_goal_id_idx" ON "anis_private_alert"("room_id", "user_id", "anis_private_alert_kind", "anis_private_alert_goal_id");
