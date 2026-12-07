-- CreateTable
CREATE TABLE "recap_draft" (
    "recap_draft_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "recap_draft_version" INTEGER NOT NULL DEFAULT 1,
    "recap_draft_status" TEXT NOT NULL DEFAULT 'draft',
    "recap_draft_body" JSONB NOT NULL,
    "confirmed_by" INTEGER,
    "confirmed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "recap_draft_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "action_proposal" (
    "action_proposal_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "room_id" INTEGER NOT NULL,
    "recap_draft_id" INTEGER NOT NULL,
    "action_proposal_key" TEXT NOT NULL,
    "action_proposal_text" TEXT NOT NULL,
    "action_proposal_owner_user_id" INTEGER,
    "action_proposal_due" TEXT,
    "action_proposal_span_ids" JSONB NOT NULL,
    "action_proposal_status" TEXT NOT NULL DEFAULT 'proposed',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "action_proposal_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room" ("room_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "action_proposal_recap_draft_id_fkey" FOREIGN KEY ("recap_draft_id") REFERENCES "recap_draft" ("recap_draft_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "recap_draft_room_id_idx" ON "recap_draft"("room_id");

-- CreateIndex
CREATE INDEX "action_proposal_room_id_idx" ON "action_proposal"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "action_proposal_draft_key_idx" ON "action_proposal"("recap_draft_id", "action_proposal_key");

