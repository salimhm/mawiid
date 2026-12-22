ALTER TABLE public.audit ADD COLUMN audit_position bigint UNIQUE;

CREATE TABLE public.audit_chain (
  tenant_id text PRIMARY KEY,
  genesis_hash text NOT NULL,
  head_hash text NOT NULL,
  head_position bigint NOT NULL DEFAULT 0
);

INSERT INTO public.audit_chain (tenant_id, genesis_hash, head_hash)
SELECT 'lds-pilot-1', genesis, genesis
FROM (SELECT encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex') AS genesis) AS install;

ALTER TABLE public.audit ADD COLUMN tenant_id text NOT NULL DEFAULT 'lds-pilot-1'
  REFERENCES public.audit_chain (tenant_id);

CREATE FUNCTION public.audit_event_hash(event public.audit, previous_hash text)
RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    previous_hash,
    encode(sha256(convert_to(jsonb_build_array(
      event.room_id, event.user_id, event.audit_action, event.audit_target, event.audit_metadata
    )::text, 'UTF8')), 'hex'),
    event.audit_id,
    extract(epoch FROM event.created_at),
    event.audit_position
  )::text, 'UTF8')), 'hex');
$$;

CREATE FUNCTION public.audit_append_tenant()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  chain public.audit_chain%ROWTYPE;
BEGIN
  SELECT * INTO STRICT chain FROM public.audit_chain WHERE tenant_id = 'lds-pilot-1' FOR UPDATE;
  IF jsonb_typeof(NEW.audit_metadata) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Audit metadata must be an object';
  END IF;
  IF NEW.audit_metadata ? 'tenant_id' AND NEW.audit_metadata ->> 'tenant_id' IS DISTINCT FROM chain.tenant_id THEN
    RAISE EXCEPTION 'Audit tenant does not match the installation';
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Audit events are append-only';
  END IF;
  NEW.audit_metadata := jsonb_build_object('agent', 'gateway') || NEW.audit_metadata ||
    jsonb_build_object('tenant_id', chain.tenant_id, 'clock_source', 'host');
  NEW.tenant_id := chain.tenant_id;
  NEW.audit_position := chain.head_position + 1;
  NEW.audit_prev_hash := chain.head_hash;
  NEW.audit_hash := public.audit_event_hash(NEW, NEW.audit_prev_hash);
  UPDATE public.audit_chain SET head_hash = NEW.audit_hash, head_position = NEW.audit_position WHERE tenant_id = chain.tenant_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER audit_append_tenant BEFORE INSERT ON public.audit
FOR EACH ROW EXECUTE FUNCTION public.audit_append_tenant();

CREATE FUNCTION public.audit_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit events are append-only';
END;
$$;

CREATE TRIGGER audit_reject_mutation BEFORE UPDATE OR DELETE OR TRUNCATE ON public.audit
FOR EACH STATEMENT EXECUTE FUNCTION public.audit_reject_mutation();

CREATE FUNCTION public.audit_verify_tenant()
RETURNS TABLE(ok boolean, rows bigint, broken_at integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  WITH chain AS (
    SELECT * FROM public.audit_chain WHERE tenant_id = 'lds-pilot-1'
  ), ordered AS (
    SELECT a.audit_id, a.tenant_id, a.audit_position, a.audit_prev_hash, a.audit_hash,
      public.audit_event_hash(a, a.audit_prev_hash) AS expected_hash,
      lag(a.audit_hash) OVER (ORDER BY a.audit_position) AS preceding_hash,
      row_number() OVER (ORDER BY a.audit_position) AS expected_position
    FROM public.audit AS a
  ), broken AS (
    SELECT audit_id FROM ordered, chain
    WHERE ordered.tenant_id IS DISTINCT FROM chain.tenant_id
      OR audit_position IS DISTINCT FROM expected_position
      OR audit_prev_hash IS DISTINCT FROM coalesce(preceding_hash, genesis_hash)
      OR audit_hash IS DISTINCT FROM expected_hash
    ORDER BY expected_position LIMIT 1
  ), totals AS (
    SELECT count(*) AS event_count,
      (SELECT audit_hash FROM ordered ORDER BY audit_position DESC LIMIT 1) AS last_hash
    FROM ordered
  )
  SELECT NOT EXISTS (SELECT 1 FROM broken)
    AND totals.event_count = chain.head_position
    AND coalesce(totals.last_hash, chain.genesis_hash) = chain.head_hash,
    totals.event_count, (SELECT audit_id FROM broken)
  FROM chain, totals;
$$;
