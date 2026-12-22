-- CreateTable
CREATE TABLE "azimuth_view" (
    "azimuth_view_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "azimuth_view_uid" TEXT NOT NULL,
    "organization_id" INTEGER NOT NULL,
    "azimuth_view_title" JSONB NOT NULL,
    "azimuth_view_description" TEXT NOT NULL DEFAULT '',
    "azimuth_view_grain" TEXT NOT NULL,
    "azimuth_view_terms" JSONB NOT NULL DEFAULT '[]',
    "azimuth_view_source" TEXT NOT NULL,
    "azimuth_view_columns" JSONB NOT NULL DEFAULT '[]',
    "azimuth_view_status" TEXT NOT NULL DEFAULT 'draft',
    "azimuth_view_version" INTEGER NOT NULL DEFAULT 1,
    "azimuth_view_approved_by" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "azimuth_view_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization" ("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "azimuth_grant" (
    "azimuth_grant_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "azimuth_grant_uid" TEXT NOT NULL,
    "azimuth_view_id" INTEGER NOT NULL,
    "azimuth_grant_subject_type" TEXT NOT NULL,
    "azimuth_grant_subject_id" INTEGER NOT NULL,
    "azimuth_grant_granted_by" INTEGER,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "azimuth_grant_azimuth_view_id_fkey" FOREIGN KEY ("azimuth_view_id") REFERENCES "azimuth_view" ("azimuth_view_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "azimuth_view_organization_id_idx" ON "azimuth_view"("organization_id");

-- CreateIndex
CREATE INDEX "azimuth_view_status_idx" ON "azimuth_view"("azimuth_view_status");

-- CreateIndex
CREATE INDEX "azimuth_view_deleted_at_idx" ON "azimuth_view"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_view_uid_idx" ON "azimuth_view"("azimuth_view_uid") WHERE "deleted_at" IS NULL;

-- CreateIndex
CREATE INDEX "azimuth_grant_subject_idx" ON "azimuth_grant"("azimuth_grant_subject_type", "azimuth_grant_subject_id");

-- CreateIndex
CREATE INDEX "azimuth_grant_deleted_at_idx" ON "azimuth_grant"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_grant_uid_idx" ON "azimuth_grant"("azimuth_grant_uid");

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_grant_view_subject_idx" ON "azimuth_grant"("azimuth_view_id", "azimuth_grant_subject_type", "azimuth_grant_subject_id") WHERE "deleted_at" IS NULL;

