-- Adel's flags (guideline §6.2, §8.3). One per phrase, detector and pack; no sensitive value is stored.
-- CreateTable
CREATE TABLE "adel_flag" (
    "adel_flag_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "adel_flag_uid" TEXT NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT 'adel',
    "adel_flag_pack_id" TEXT NOT NULL,
    "adel_flag_pack_version" TEXT NOT NULL,
    "adel_flag_clause_id" TEXT NOT NULL,
    "adel_flag_severity" TEXT NOT NULL,
    "adel_flag_detector_id" TEXT NOT NULL,
    "adel_flag_span_id" TEXT NOT NULL,
    "adel_flag_span_ids" JSONB NOT NULL,
    "adel_flag_note" TEXT NOT NULL,
    "adel_flag_source" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "adel_flag_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "adel_flag_uid_idx" ON "adel_flag"("adel_flag_uid");

-- CreateIndex
CREATE INDEX "adel_flag_room_id_idx" ON "adel_flag"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "adel_flag_room_id_span_detector_pack_idx" ON "adel_flag"("room_id", "adel_flag_span_id", "adel_flag_detector_id", "adel_flag_pack_id");

