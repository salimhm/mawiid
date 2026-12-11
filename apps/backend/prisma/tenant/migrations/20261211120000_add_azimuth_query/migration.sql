-- CreateTable
CREATE TABLE "azimuth_query" (
    "azimuth_query_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "azimuth_query_uid" TEXT NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "agent" TEXT NOT NULL DEFAULT 'azimuth',
    "user_id" INTEGER NOT NULL,
    "transcript_segment_id" TEXT,
    "azimuth_query_question" TEXT NOT NULL,
    "azimuth_query_language" TEXT NOT NULL,
    "azimuth_query_status" TEXT NOT NULL DEFAULT 'pending',
    "azimuth_query_plan" JSONB,
    "azimuth_query_view_id" TEXT,
    "azimuth_query_grant_id" TEXT,
    "azimuth_query_gate_query_id" TEXT,
    "azimuth_query_row_count" INTEGER NOT NULL DEFAULT 0,
    "azimuth_query_masked_columns" JSONB NOT NULL DEFAULT '[]',
    "azimuth_query_refusal" TEXT,
    "azimuth_query_answer" JSONB,
    "azimuth_query_duration_ms" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" DATETIME,
    "deleted_at" DATETIME,
    CONSTRAINT "azimuth_query_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_query_uid_idx" ON "azimuth_query"("azimuth_query_uid");

-- CreateIndex
CREATE INDEX "azimuth_query_room_id_user_id_idx" ON "azimuth_query"("room_id", "user_id");

-- CreateIndex
CREATE INDEX "azimuth_query_deleted_at_idx" ON "azimuth_query"("deleted_at");

