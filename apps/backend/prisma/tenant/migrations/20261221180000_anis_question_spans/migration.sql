-- The asker's phrases a question was spoken in (push-to-talk).
ALTER TABLE "anis_question" ADD COLUMN "anis_question_span_ids" JSONB NOT NULL DEFAULT '[]';
