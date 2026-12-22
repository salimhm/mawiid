-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "organization" (
    "organization_id" SERIAL NOT NULL,
    "organization_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "organization_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "department" (
    "department_id" SERIAL NOT NULL,
    "organization_id" INTEGER NOT NULL,
    "department_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "department_pkey" PRIMARY KEY ("department_id")
);

-- CreateTable
CREATE TABLE "user" (
    "user_id" SERIAL NOT NULL,
    "user_phone" TEXT,
    "user_username" TEXT,
    "user_email" TEXT,
    "user_email_verified_at" TIMESTAMP(3),
    "user_password_hash" TEXT,
    "user_session_version" INTEGER NOT NULL DEFAULT 0,
    "user_first_name" TEXT NOT NULL,
    "user_last_name" TEXT NOT NULL,
    "user_image" TEXT,
    "user_language" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "user_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "member" (
    "member_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "department_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "member_pkey" PRIMARY KEY ("member_id")
);

-- CreateTable
CREATE TABLE "vault" (
    "vault_id" SERIAL NOT NULL,
    "vault_owner_type" TEXT NOT NULL,
    "vault_owner_id" INTEGER NOT NULL,
    "vault_database_url" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "vault_pkey" PRIMARY KEY ("vault_id")
);

-- CreateTable
CREATE TABLE "room_route" (
    "room_route_id" SERIAL NOT NULL,
    "room_uid" TEXT NOT NULL,
    "vault_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_route_pkey" PRIMARY KEY ("room_route_id")
);

-- CreateTable
CREATE TABLE "room_visit" (
    "room_visit_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "room_uid" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_visit_pkey" PRIMARY KEY ("room_visit_id")
);

-- CreateTable
CREATE TABLE "azimuth_view" (
    "azimuth_view_id" SERIAL NOT NULL,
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
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "azimuth_view_pkey" PRIMARY KEY ("azimuth_view_id")
);

-- CreateTable
CREATE TABLE "azimuth_grant" (
    "azimuth_grant_id" SERIAL NOT NULL,
    "azimuth_grant_uid" TEXT NOT NULL,
    "azimuth_view_id" INTEGER NOT NULL,
    "azimuth_grant_subject_type" TEXT NOT NULL,
    "azimuth_grant_subject_id" INTEGER NOT NULL,
    "azimuth_grant_granted_by" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "azimuth_grant_pkey" PRIMARY KEY ("azimuth_grant_id")
);

-- CreateTable
CREATE TABLE "file" (
    "file_id" TEXT NOT NULL,
    "file_name" TEXT,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "file_pkey" PRIMARY KEY ("file_id")
);

-- CreateTable
CREATE TABLE "access" (
    "access_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "actions" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "access_pkey" PRIMARY KEY ("access_id")
);

-- CreateTable
CREATE TABLE "room" (
    "room_id" SERIAL NOT NULL,
    "room_uid" TEXT NOT NULL,
    "room_title" TEXT NOT NULL,
    "room_type" TEXT NOT NULL,
    "room_status" TEXT NOT NULL,
    "room_visibility" TEXT NOT NULL,
    "room_max_participants" INTEGER NOT NULL,
    "room_locked" BOOLEAN NOT NULL DEFAULT false,
    "room_lobby_enabled" BOOLEAN NOT NULL DEFAULT false,
    "room_translation_enabled" BOOLEAN NOT NULL DEFAULT false,
    "room_recording_allowed" BOOLEAN NOT NULL DEFAULT false,
    "room_encrypted" BOOLEAN NOT NULL DEFAULT false,
    "room_scheduled_at" TIMESTAMP(3),
    "room_started_at" TIMESTAMP(3),
    "room_closed_at" TIMESTAMP(3),
    "room_close_reason" TEXT,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_pkey" PRIMARY KEY ("room_id")
);

-- CreateTable
CREATE TABLE "room_member" (
    "room_member_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "room_member_role" TEXT NOT NULL,
    "room_member_status" TEXT NOT NULL,
    "room_member_banned_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_member_pkey" PRIMARY KEY ("room_member_id")
);

-- CreateTable
CREATE TABLE "message" (
    "message_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "message_client_id" TEXT NOT NULL,
    "message_text" TEXT NOT NULL,
    "message_file_ids" JSONB NOT NULL DEFAULT '[]',
    "message_reply_to_id" INTEGER,
    "message_edited_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "message_pkey" PRIMARY KEY ("message_id")
);

-- CreateTable
CREATE TABLE "transcript" (
    "transcript_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "transcript_segment_id" TEXT NOT NULL,
    "transcript_language" TEXT NOT NULL,
    "transcript_text" TEXT NOT NULL,
    "transcript_started_ms" INTEGER NOT NULL,
    "transcript_ended_ms" INTEGER NOT NULL,
    "transcript_confidence" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "transcript_pkey" PRIMARY KEY ("transcript_id")
);

-- CreateTable
CREATE TABLE "translation" (
    "translation_id" SERIAL NOT NULL,
    "transcript_id" INTEGER NOT NULL,
    "translation_language" TEXT NOT NULL,
    "translation_text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "translation_pkey" PRIMARY KEY ("translation_id")
);

-- CreateTable
CREATE TABLE "audit" (
    "audit_id" SERIAL NOT NULL,
    "room_id" INTEGER,
    "user_id" INTEGER,
    "audit_action" TEXT NOT NULL,
    "audit_target" TEXT NOT NULL,
    "audit_metadata" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),
    "audit_prev_hash" TEXT,
    "audit_hash" TEXT,

    CONSTRAINT "audit_pkey" PRIMARY KEY ("audit_id")
);

-- CreateTable
CREATE TABLE "room_brief" (
    "room_brief_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "user_id" INTEGER NOT NULL,
    "room_brief_goal" TEXT NOT NULL,
    "room_brief_minutes" INTEGER NOT NULL,
    "room_brief_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_brief_pkey" PRIMARY KEY ("room_brief_id")
);

-- CreateTable
CREATE TABLE "room_agenda_item" (
    "room_agenda_item_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "room_agenda_item_key" TEXT NOT NULL,
    "room_agenda_item_title" TEXT NOT NULL,
    "room_agenda_item_hints" TEXT NOT NULL DEFAULT '',
    "room_agenda_item_critical" BOOLEAN NOT NULL DEFAULT false,
    "room_agenda_item_position" INTEGER NOT NULL,
    "room_agenda_item_state" TEXT NOT NULL DEFAULT 'open',
    "room_agenda_item_hits" INTEGER NOT NULL DEFAULT 0,
    "room_agenda_item_covered_span_ids" JSONB NOT NULL,
    "room_agenda_item_covered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_agenda_item_pkey" PRIMARY KEY ("room_agenda_item_id")
);

-- CreateTable
CREATE TABLE "room_private_brief" (
    "room_private_brief_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "user_id" INTEGER NOT NULL,
    "room_private_brief_goal" TEXT NOT NULL,
    "room_private_brief_minutes" INTEGER NOT NULL,
    "room_private_brief_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_private_brief_pkey" PRIMARY KEY ("room_private_brief_id")
);

-- CreateTable
CREATE TABLE "room_private_item" (
    "room_private_item_id" SERIAL NOT NULL,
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
    "room_private_item_covered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "room_private_item_pkey" PRIMARY KEY ("room_private_item_id")
);

-- CreateTable
CREATE TABLE "anis_private_alert" (
    "anis_private_alert_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT 'anis',
    "user_id" INTEGER NOT NULL,
    "anis_private_alert_kind" TEXT NOT NULL,
    "anis_private_alert_goal_id" TEXT NOT NULL DEFAULT '',
    "anis_private_alert_severity" TEXT NOT NULL,
    "anis_private_alert_title" TEXT NOT NULL,
    "anis_private_alert_text" TEXT NOT NULL,
    "anis_private_alert_item_keys" JSONB NOT NULL,
    "anis_private_alert_minutes_left" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anis_private_alert_pkey" PRIMARY KEY ("anis_private_alert_id")
);

-- CreateTable
CREATE TABLE "anis_alert" (
    "anis_alert_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT 'anis',
    "anis_alert_kind" TEXT NOT NULL,
    "anis_alert_goal_id" TEXT NOT NULL DEFAULT '',
    "anis_alert_severity" TEXT NOT NULL,
    "anis_alert_title" TEXT NOT NULL,
    "anis_alert_text" TEXT NOT NULL,
    "anis_alert_item_keys" JSONB NOT NULL,
    "anis_alert_minutes_left" INTEGER,
    "recipient_user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anis_alert_pkey" PRIMARY KEY ("anis_alert_id")
);

-- CreateTable
CREATE TABLE "anis_question" (
    "anis_question_id" SERIAL NOT NULL,
    "anis_question_uid" TEXT NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT 'anis',
    "user_id" INTEGER NOT NULL,
    "anis_question_text" TEXT NOT NULL,
    "anis_question_status" TEXT NOT NULL DEFAULT 'pending',
    "anis_question_answer" JSONB,
    "anis_question_span_ids" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" TIMESTAMP(3),

    CONSTRAINT "anis_question_pkey" PRIMARY KEY ("anis_question_id")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "ai_usage_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "user_id" INTEGER,
    "ai_usage_agent" TEXT NOT NULL,
    "ai_usage_profile" TEXT NOT NULL,
    "ai_usage_model" TEXT NOT NULL,
    "ai_usage_tokens_in" INTEGER NOT NULL DEFAULT 0,
    "ai_usage_tokens_out" INTEGER NOT NULL DEFAULT 0,
    "ai_usage_latency_ms" INTEGER NOT NULL,
    "ai_usage_outcome" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("ai_usage_id")
);

-- CreateTable
CREATE TABLE "recap_draft" (
    "recap_draft_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT 'anis',
    "recap_draft_version" INTEGER NOT NULL DEFAULT 1,
    "recap_draft_status" TEXT NOT NULL DEFAULT 'draft',
    "recap_draft_body" JSONB NOT NULL,
    "confirmed_by" INTEGER,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recap_draft_pkey" PRIMARY KEY ("recap_draft_id")
);

-- CreateTable
CREATE TABLE "action_proposal" (
    "action_proposal_id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "tenant_id" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT 'anis',
    "recap_draft_id" INTEGER NOT NULL,
    "action_proposal_key" TEXT NOT NULL,
    "action_proposal_text" TEXT NOT NULL,
    "action_proposal_owner_user_id" INTEGER,
    "action_proposal_due" TEXT,
    "action_proposal_span_ids" JSONB NOT NULL,
    "action_proposal_status" TEXT NOT NULL DEFAULT 'proposed',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "action_proposal_pkey" PRIMARY KEY ("action_proposal_id")
);

-- CreateTable
CREATE TABLE "adel_flag" (
    "adel_flag_id" SERIAL NOT NULL,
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
    "adel_flag_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adel_flag_pkey" PRIMARY KEY ("adel_flag_id")
);

-- CreateTable
CREATE TABLE "azimuth_query" (
    "azimuth_query_id" SERIAL NOT NULL,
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
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "azimuth_query_pkey" PRIMARY KEY ("azimuth_query_id")
);

-- CreateIndex
CREATE INDEX "organization_name_idx" ON "organization"("organization_name");

-- CreateIndex
CREATE INDEX "organization_deleted_at_idx" ON "organization"("deleted_at");

-- CreateIndex
CREATE INDEX "department_organization_id_idx" ON "department"("organization_id");

-- CreateIndex
CREATE INDEX "department_name_idx" ON "department"("department_name");

-- CreateIndex
CREATE INDEX "department_deleted_at_idx" ON "department"("deleted_at");

-- CreateIndex
CREATE INDEX "user_first_name_idx" ON "user"("user_first_name");

-- CreateIndex
CREATE INDEX "user_last_name_idx" ON "user"("user_last_name");

-- CreateIndex
CREATE INDEX "user_deleted_at_idx" ON "user"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_phone_idx" ON "user"("user_phone") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "user_username_idx" ON "user"("user_username") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_idx" ON "user"("user_email") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE INDEX "member_department_id_idx" ON "member"("department_id");

-- CreateIndex
CREATE INDEX "member_deleted_at_idx" ON "member"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "member_user_id_department_id_idx" ON "member"("user_id", "department_id") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE INDEX "vault_deleted_at_idx" ON "vault"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "vault_owner_type_owner_id_idx" ON "vault"("vault_owner_type", "vault_owner_id") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE INDEX "room_route_vault_id_idx" ON "room_route"("vault_id");

-- CreateIndex
CREATE INDEX "room_route_deleted_at_idx" ON "room_route"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_route_room_uid_idx" ON "room_route"("room_uid");

-- CreateIndex
CREATE INDEX "room_visit_user_id_updated_at_idx" ON "room_visit"("user_id", "updated_at");

-- CreateIndex
CREATE INDEX "room_visit_deleted_at_idx" ON "room_visit"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_visit_user_id_room_uid_idx" ON "room_visit"("user_id", "room_uid");

-- CreateIndex
CREATE INDEX "azimuth_view_organization_id_idx" ON "azimuth_view"("organization_id");

-- CreateIndex
CREATE INDEX "azimuth_view_status_idx" ON "azimuth_view"("azimuth_view_status");

-- CreateIndex
CREATE INDEX "azimuth_view_deleted_at_idx" ON "azimuth_view"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_view_uid_idx" ON "azimuth_view"("azimuth_view_uid") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE INDEX "azimuth_grant_subject_idx" ON "azimuth_grant"("azimuth_grant_subject_type", "azimuth_grant_subject_id");

-- CreateIndex
CREATE INDEX "azimuth_grant_deleted_at_idx" ON "azimuth_grant"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_grant_uid_idx" ON "azimuth_grant"("azimuth_grant_uid");

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_grant_view_subject_idx" ON "azimuth_grant"("azimuth_view_id", "azimuth_grant_subject_type", "azimuth_grant_subject_id") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE INDEX "file_deleted_at_idx" ON "file"("deleted_at");

-- CreateIndex
CREATE INDEX "access_deleted_at_idx" ON "access"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "access_user_id_idx" ON "access"("user_id") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE INDEX "room_status_idx" ON "room"("room_status");

-- CreateIndex
CREATE INDEX "room_user_id_idx" ON "room"("user_id");

-- CreateIndex
CREATE INDEX "room_deleted_at_idx" ON "room"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_uid_idx" ON "room"("room_uid");

-- CreateIndex
CREATE INDEX "room_member_user_id_idx" ON "room_member"("user_id");

-- CreateIndex
CREATE INDEX "room_member_banned_at_idx" ON "room_member"("room_member_banned_at");

-- CreateIndex
CREATE INDEX "room_member_deleted_at_idx" ON "room_member"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_member_room_id_user_id_idx" ON "room_member"("room_id", "user_id") WHERE ("deleted_at" IS NULL);

-- CreateIndex
CREATE INDEX "message_room_id_deleted_at_message_id_idx" ON "message"("room_id", "deleted_at", "message_id");

-- CreateIndex
CREATE INDEX "message_user_id_idx" ON "message"("user_id");

-- CreateIndex
CREATE INDEX "message_reply_to_id_idx" ON "message"("message_reply_to_id");

-- CreateIndex
CREATE INDEX "message_deleted_at_idx" ON "message"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "message_room_id_user_id_message_client_id_idx" ON "message"("room_id", "user_id", "message_client_id");

-- CreateIndex
CREATE INDEX "transcript_user_id_idx" ON "transcript"("user_id");

-- CreateIndex
CREATE INDEX "transcript_deleted_at_idx" ON "transcript"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "transcript_room_id_segment_id_idx" ON "transcript"("room_id", "transcript_segment_id");

-- CreateIndex
CREATE INDEX "translation_deleted_at_idx" ON "translation"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "translation_transcript_id_language_idx" ON "translation"("transcript_id", "translation_language");

-- CreateIndex
CREATE INDEX "audit_room_id_idx" ON "audit"("room_id");

-- CreateIndex
CREATE INDEX "audit_action_idx" ON "audit"("audit_action");

-- CreateIndex
CREATE INDEX "audit_created_at_idx" ON "audit"("created_at");

-- CreateIndex
CREATE INDEX "audit_deleted_at_idx" ON "audit"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "audit_chain_idx" ON "audit"("room_id", "audit_prev_hash") WHERE (audit_prev_hash IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "room_brief_room_id_idx" ON "room_brief"("room_id");

-- CreateIndex
CREATE INDEX "room_agenda_item_deleted_at_idx" ON "room_agenda_item"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_agenda_item_room_id_key_idx" ON "room_agenda_item"("room_id", "room_agenda_item_key");

-- CreateIndex
CREATE UNIQUE INDEX "room_private_brief_room_id_user_id_idx" ON "room_private_brief"("room_id", "user_id");

-- CreateIndex
CREATE INDEX "room_private_item_deleted_at_idx" ON "room_private_item"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_private_item_room_id_user_id_key_idx" ON "room_private_item"("room_id", "user_id", "room_private_item_key");

-- CreateIndex
CREATE UNIQUE INDEX "anis_private_alert_room_id_user_id_kind_goal_id_idx" ON "anis_private_alert"("room_id", "user_id", "anis_private_alert_kind", "anis_private_alert_goal_id");

-- CreateIndex
CREATE UNIQUE INDEX "anis_alert_room_id_kind_goal_id_idx" ON "anis_alert"("room_id", "anis_alert_kind", "anis_alert_goal_id");

-- CreateIndex
CREATE UNIQUE INDEX "anis_question_uid_idx" ON "anis_question"("anis_question_uid");

-- CreateIndex
CREATE INDEX "anis_question_room_id_user_id_idx" ON "anis_question"("room_id", "user_id");

-- CreateIndex
CREATE INDEX "ai_usage_room_id_idx" ON "ai_usage"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "recap_draft_room_id_idx" ON "recap_draft"("room_id");

-- CreateIndex
CREATE INDEX "action_proposal_room_id_idx" ON "action_proposal"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "action_proposal_draft_key_idx" ON "action_proposal"("recap_draft_id", "action_proposal_key");

-- CreateIndex
CREATE UNIQUE INDEX "adel_flag_uid_idx" ON "adel_flag"("adel_flag_uid");

-- CreateIndex
CREATE INDEX "adel_flag_room_id_idx" ON "adel_flag"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "adel_flag_room_id_span_detector_pack_idx" ON "adel_flag"("room_id", "adel_flag_span_id", "adel_flag_detector_id", "adel_flag_pack_id");

-- CreateIndex
CREATE UNIQUE INDEX "azimuth_query_uid_idx" ON "azimuth_query"("azimuth_query_uid");

-- CreateIndex
CREATE INDEX "azimuth_query_room_id_user_id_idx" ON "azimuth_query"("room_id", "user_id");

-- CreateIndex
CREATE INDEX "azimuth_query_deleted_at_idx" ON "azimuth_query"("deleted_at");

-- AddForeignKey
ALTER TABLE "department" ADD CONSTRAINT "department_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member" ADD CONSTRAINT "member_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("department_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_route" ADD CONSTRAINT "room_route_vault_id_fkey" FOREIGN KEY ("vault_id") REFERENCES "vault"("vault_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_visit" ADD CONSTRAINT "room_visit_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "azimuth_view" ADD CONSTRAINT "azimuth_view_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "azimuth_grant" ADD CONSTRAINT "azimuth_grant_azimuth_view_id_fkey" FOREIGN KEY ("azimuth_view_id") REFERENCES "azimuth_view"("azimuth_view_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_member" ADD CONSTRAINT "room_member_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message" ADD CONSTRAINT "message_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript" ADD CONSTRAINT "transcript_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "translation" ADD CONSTRAINT "translation_transcript_id_fkey" FOREIGN KEY ("transcript_id") REFERENCES "transcript"("transcript_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_brief" ADD CONSTRAINT "room_brief_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_agenda_item" ADD CONSTRAINT "room_agenda_item_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_private_brief" ADD CONSTRAINT "room_private_brief_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_private_item" ADD CONSTRAINT "room_private_item_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anis_private_alert" ADD CONSTRAINT "anis_private_alert_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anis_alert" ADD CONSTRAINT "anis_alert_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anis_question" ADD CONSTRAINT "anis_question_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recap_draft" ADD CONSTRAINT "recap_draft_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_proposal" ADD CONSTRAINT "action_proposal_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_proposal" ADD CONSTRAINT "action_proposal_recap_draft_id_fkey" FOREIGN KEY ("recap_draft_id") REFERENCES "recap_draft"("recap_draft_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adel_flag" ADD CONSTRAINT "adel_flag_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "azimuth_query" ADD CONSTRAINT "azimuth_query_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("room_id") ON DELETE RESTRICT ON UPDATE CASCADE;
