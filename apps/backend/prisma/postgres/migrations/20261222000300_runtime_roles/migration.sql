DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gateway_role') THEN CREATE ROLE gateway_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anis_role') THEN CREATE ROLE anis_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'adel_role') THEN CREATE ROLE adel_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gate_role') THEN CREATE ROLE gate_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mawiid_agents_role') THEN CREATE ROLE mawiid_agents_role NOLOGIN; END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO gateway_role, anis_role, adel_role, gate_role, mawiid_agents_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  organization, department, "user", member, vault, room_route, room_visit, azimuth_view, azimuth_grant,
  file, access, room, room_member, message, transcript, translation, room_brief, room_agenda_item,
  room_private_brief, room_private_item, anis_private_alert, anis_alert, anis_question, ai_usage,
  recap_draft, action_proposal, adel_flag, azimuth_query TO gateway_role;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO gateway_role;

GRANT SELECT ON room, room_member, room_brief, room_agenda_item, room_private_brief,
  room_private_item, transcript, translation TO anis_role;
GRANT SELECT, INSERT, UPDATE ON anis_alert, anis_private_alert, anis_question, ai_usage,
  recap_draft, action_proposal TO anis_role;
GRANT UPDATE ON room_brief, room_agenda_item, room_private_brief, room_private_item TO anis_role;
GRANT USAGE ON SEQUENCE anis_alert_anis_alert_id_seq, anis_private_alert_anis_private_alert_id_seq,
  anis_question_anis_question_id_seq, ai_usage_ai_usage_id_seq, recap_draft_recap_draft_id_seq,
  action_proposal_action_proposal_id_seq TO anis_role;

GRANT SELECT ON room, transcript, translation TO adel_role;
GRANT SELECT, INSERT ON adel_flag TO adel_role;
GRANT USAGE ON SEQUENCE adel_flag_adel_flag_id_seq TO adel_role;

GRANT SELECT ON room_route, vault, room, "user", member, department, azimuth_view, azimuth_grant TO gate_role;

GRANT anis_role, adel_role TO mawiid_agents_role;
GRANT SELECT ON "user", member, department, room_route, vault, azimuth_view, azimuth_grant, azimuth_query TO mawiid_agents_role;
GRANT UPDATE ON azimuth_query, room, room_route TO mawiid_agents_role;
GRANT SELECT, DELETE ON room_visit, message, room_member, room_brief, room_agenda_item, room_private_brief,
  room_private_item, transcript, translation, anis_alert, anis_private_alert, anis_question,
  recap_draft, action_proposal, adel_flag, azimuth_query TO mawiid_agents_role;

GRANT SELECT, INSERT ON audit TO gateway_role, anis_role, adel_role, gate_role;
GRANT USAGE ON SEQUENCE audit_audit_id_seq TO anis_role, adel_role, gate_role;
REVOKE EXECUTE ON FUNCTION public.audit_verify_tenant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.audit_verify_tenant() TO gateway_role;
