-- CreateTable
CREATE TABLE "room_brief" (
    "room_brief_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "room_brief_goal" TEXT NOT NULL,
    "room_brief_minutes" INTEGER NOT NULL,
    "room_brief_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "room_brief_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "room_agenda_item" (
    "room_agenda_item_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "room_agenda_item_key" TEXT NOT NULL,
    "room_agenda_item_title" TEXT NOT NULL,
    "room_agenda_item_hints" TEXT NOT NULL DEFAULT '',
    "room_agenda_item_critical" BOOLEAN NOT NULL DEFAULT false,
    "room_agenda_item_position" INTEGER NOT NULL,
    "room_agenda_item_state" TEXT NOT NULL DEFAULT 'open',
    "room_agenda_item_hits" INTEGER NOT NULL DEFAULT 0,
    "room_agenda_item_covered_span_ids" JSONB NOT NULL,
    "room_agenda_item_covered_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "room_agenda_item_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "anis_alert" (
    "anis_alert_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "anis_alert_kind" TEXT NOT NULL,
    "anis_alert_severity" TEXT NOT NULL,
    "anis_alert_title" TEXT NOT NULL,
    "anis_alert_text" TEXT NOT NULL,
    "anis_alert_item_keys" JSONB NOT NULL,
    "anis_alert_minutes_left" INTEGER,
    "recipient_user_id" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "anis_alert_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "room_brief_room_id_idx" ON "room_brief"("room_id");

-- CreateIndex
CREATE INDEX "room_agenda_item_deleted_at_idx" ON "room_agenda_item"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_agenda_item_room_id_key_idx" ON "room_agenda_item"("room_id", "room_agenda_item_key");

-- CreateIndex
CREATE UNIQUE INDEX "anis_alert_room_id_kind_idx" ON "anis_alert"("room_id", "anis_alert_kind");

