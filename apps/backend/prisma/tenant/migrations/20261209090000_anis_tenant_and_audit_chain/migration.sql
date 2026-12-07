-- Anis records carry tenant_id and agent (architecture §3, §8). Agent audit rows are
-- hash-chained per room (guideline §8.2); the partial unique index stops the chain forking.

-- AlterTable
ALTER TABLE "audit" ADD COLUMN "audit_prev_hash" TEXT;
ALTER TABLE "audit" ADD COLUMN "audit_hash" TEXT;
ALTER TABLE "room_brief" ADD COLUMN "tenant_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "anis_alert" ADD COLUMN "tenant_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "anis_alert" ADD COLUMN "agent" TEXT NOT NULL DEFAULT 'anis';
ALTER TABLE "anis_question" ADD COLUMN "tenant_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "anis_question" ADD COLUMN "agent" TEXT NOT NULL DEFAULT 'anis';
ALTER TABLE "ai_usage" ADD COLUMN "tenant_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "recap_draft" ADD COLUMN "tenant_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "recap_draft" ADD COLUMN "agent" TEXT NOT NULL DEFAULT 'anis';
ALTER TABLE "action_proposal" ADD COLUMN "tenant_id" TEXT NOT NULL DEFAULT '';
ALTER TABLE "action_proposal" ADD COLUMN "agent" TEXT NOT NULL DEFAULT 'anis';

-- CreateIndex
CREATE UNIQUE INDEX "audit_chain_idx" ON "audit"("room_id", "audit_prev_hash") WHERE audit_prev_hash IS NOT NULL;
