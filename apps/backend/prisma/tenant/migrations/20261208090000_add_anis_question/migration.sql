-- CreateTable
CREATE TABLE "anis_question" (
    "anis_question_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "anis_question_uid" TEXT NOT NULL,
    "room_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "anis_question_text" TEXT NOT NULL,
    "anis_question_status" TEXT NOT NULL DEFAULT 'pending',
    "anis_question_answer" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" DATETIME,
    CONSTRAINT "anis_question_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "ai_usage_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "user_id" INTEGER,
    "ai_usage_agent" TEXT NOT NULL,
    "ai_usage_profile" TEXT NOT NULL,
    "ai_usage_model" TEXT NOT NULL,
    "ai_usage_tokens_in" INTEGER NOT NULL DEFAULT 0,
    "ai_usage_tokens_out" INTEGER NOT NULL DEFAULT 0,
    "ai_usage_latency_ms" INTEGER NOT NULL,
    "ai_usage_outcome" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_usage_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "anis_question_uid_idx" ON "anis_question"("anis_question_uid");

-- CreateIndex
CREATE INDEX "anis_question_room_id_user_id_idx" ON "anis_question"("room_id", "user_id");

-- CreateIndex
CREATE INDEX "ai_usage_room_id_idx" ON "ai_usage"("room_id");

