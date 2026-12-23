-- CreateTable
CREATE TABLE "room_private_brief" (
    "room_private_brief_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "user_id" INTEGER NOT NULL,
    "room_private_brief_goal" TEXT NOT NULL,
    "room_private_brief_minutes" INTEGER NOT NULL,
    "room_private_brief_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "room_private_brief_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "room_private_item" (
    "room_private_item_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "room_private_item_key" TEXT NOT NULL,
    "room_private_item_title" TEXT NOT NULL,
    "room_private_item_hints" TEXT NOT NULL DEFAULT '',
    "room_private_item_critical" BOOLEAN NOT NULL DEFAULT false,
    "room_private_item_position" INTEGER NOT NULL,
    "room_private_item_state" TEXT NOT NULL DEFAULT 'open',
    "room_private_item_hits" INTEGER NOT NULL DEFAULT 0,
    "room_private_item_covered_span_ids" JSONB NOT NULL,
    "room_private_item_covered_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "room_private_item_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "anis_private_alert" (
    "anis_private_alert_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT 'anis',
    "user_id" INTEGER NOT NULL,
    "anis_private_alert_kind" TEXT NOT NULL,
    "anis_private_alert_severity" TEXT NOT NULL,
    "anis_private_alert_title" TEXT NOT NULL,
    "anis_private_alert_text" TEXT NOT NULL,
    "anis_private_alert_item_keys" JSONB NOT NULL,
    "anis_private_alert_minutes_left" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "anis_private_alert_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "room_private_brief_room_id_user_id_idx" ON "room_private_brief"("room_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_private_item_room_id_user_id_key_idx" ON "room_private_item"("room_id", "user_id", "room_private_item_key");

-- CreateIndex
CREATE INDEX "room_private_item_deleted_at_idx" ON "room_private_item"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "anis_private_alert_room_id_user_id_kind_idx" ON "anis_private_alert"("room_id", "user_id", "anis_private_alert_kind");
