-- CreateTable
CREATE TABLE "room_visit" (
    "room_visit_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "room_uid" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "room_visit_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user" ("user_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "room_visit_user_id_updated_at_idx" ON "room_visit"("user_id", "updated_at");

-- CreateIndex
CREATE INDEX "room_visit_deleted_at_idx" ON "room_visit"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_visit_user_id_room_uid_idx" ON "room_visit"("user_id", "room_uid");

