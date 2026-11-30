-- A browser may request that real RFQ recipients be notified. Resolve the
-- recipient, preferences and message from database records, and serialize
-- repeat requests for the same RFQ so they cannot queue duplicate messages.
CREATE OR REPLACE FUNCTION public.log_rfq_supplier_notifications(p_rfq_id uuid, p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  inserted integer;
BEGIN
  IF NOT public.user_can_edit_rfq(p_rfq_id, auth.uid()) OR NOT EXISTS (
    SELECT FROM public.profiles p WHERE p.id = auth.uid() AND NOT p.is_suspended
  ) THEN
    RAISE EXCEPTION 'Not authorised to notify suppliers for this RFQ' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Expected a list of requested deliveries' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_rows) > 200 THEN
    RAISE EXCEPTION 'Too many requested deliveries' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_rfq_id::text, 0));
  INSERT INTO public.notification_deliveries (user_id, channel, template_key, payload)
  SELECT DISTINCT p.id, requested.value->>'channel', 'rfq_received', jsonb_build_object(
    'rfq_id', r.id, 'title', 'New quote request',
    'body', 'A builder requested a quote. Open your ZimEstimate supplier dashboard to view it.'
  )
  FROM public.rfq_requests r
  JOIN public.rfq_recipients recipient ON recipient.rfq_id = r.id
  JOIN public.suppliers s ON s.id = recipient.supplier_id AND s.deleted_at IS NULL
  JOIN public.profiles p ON p.id = s.user_id AND NOT p.is_suspended
  CROSS JOIN jsonb_array_elements(p_rows) AS requested(value)
  WHERE r.id = p_rfq_id AND r.status IN ('open', 'quoted')
    AND recipient.status IN ('notified', 'viewed') AND p.notify_rfq
    AND requested.value->>'user_id' = p.id::text
    AND (
      (requested.value->>'channel' = 'email' AND p.notify_email)
      OR (requested.value->>'channel' = 'whatsapp' AND p.notify_whatsapp)
    )
    AND NOT EXISTS (
      SELECT FROM public.notification_deliveries d
      WHERE d.user_id = p.id AND d.channel = requested.value->>'channel'
        AND d.template_key = 'rfq_received' AND d.status <> 'held' AND d.payload->>'rfq_id' = r.id::text
    );
  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted;
END;
$$;
REVOKE ALL ON FUNCTION public.log_rfq_supplier_notifications(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_rfq_supplier_notifications(uuid, jsonb) TO authenticated;

-- Send quote updates from the saved RFQ/recipient transition; read the other
-- party's preferences inside the database instead of exposing them to clients.
CREATE FUNCTION public.queue_rfq_quote_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  rfq_id uuid;
  recipient_id uuid;
  notice text;
  title text;
  body text;
BEGIN
  IF TG_TABLE_NAME = 'rfq_recipients' THEN
    IF NEW.status <> 'quoted' OR OLD.status = 'quoted' OR NOT public.user_owns_supplier(NEW.supplier_id, auth.uid()) THEN
      RETURN NEW;
    END IF;
    SELECT r.id, r.user_id INTO rfq_id, recipient_id
    FROM public.rfq_requests r JOIN public.rfq_quotes q ON q.rfq_id = r.id
    WHERE r.id = NEW.rfq_id AND q.supplier_id = NEW.supplier_id AND q.status = 'submitted';
    notice := 'quote_submitted';
    title := 'A supplier submitted a quote';
    body := 'Open your ZimEstimate project to review the quote.';
  ELSE
    IF NEW.status <> 'accepted' OR NEW.accepted_quote_id IS NULL
        OR NEW.accepted_quote_id IS NOT DISTINCT FROM OLD.accepted_quote_id
        OR NOT public.user_can_edit_rfq(NEW.id, auth.uid()) THEN
      RETURN NEW;
    END IF;
    SELECT NEW.id, s.user_id INTO rfq_id, recipient_id
    FROM public.rfq_quotes q JOIN public.suppliers s ON s.id = q.supplier_id AND s.deleted_at IS NULL
    WHERE q.id = NEW.accepted_quote_id AND q.rfq_id = NEW.id AND q.status = 'accepted';
    notice := 'quote_accepted';
    title := 'A builder accepted your quote';
    body := 'Open your ZimEstimate supplier dashboard to view the quote.';
  END IF;

  IF recipient_id IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(rfq_id::text, 0));
  INSERT INTO public.notification_deliveries (user_id, channel, template_key, payload)
  SELECT p.id, channels.channel, notice, jsonb_build_object('title', title, 'body', body, 'rfq_id', rfq_id)
  FROM public.profiles p
  CROSS JOIN LATERAL (VALUES ('email', p.notify_email), ('whatsapp', p.notify_whatsapp)) AS channels(channel, enabled)
  WHERE p.id = recipient_id AND p.notify_quote_updates AND NOT p.is_suspended AND channels.enabled
    AND NOT EXISTS (
      SELECT FROM public.notification_deliveries d WHERE d.user_id = p.id AND d.channel = channels.channel
        AND d.template_key = notice AND d.status <> 'held' AND d.payload->>'rfq_id' = rfq_id::text
    );
  RETURN NEW;
END;
$$;
CREATE TRIGGER queue_rfq_quote_submitted AFTER UPDATE OF status ON public.rfq_recipients
  FOR EACH ROW EXECUTE FUNCTION public.queue_rfq_quote_update();
CREATE TRIGGER queue_rfq_quote_accepted AFTER UPDATE OF accepted_quote_id ON public.rfq_requests
  FOR EACH ROW EXECUTE FUNCTION public.queue_rfq_quote_update();
REVOKE ALL ON FUNCTION public.queue_rfq_quote_update() FROM PUBLIC, anon, authenticated;

-- Browser writes to the project inbox are for price and usage notices only.
-- Other types are created by verified invitations, activity, and photo routes.
ALTER POLICY "Project members can create owner notifications" ON public.project_notifications
  WITH CHECK (type IN ('price_update', 'usage', 'low_stock') AND quick_boq_id IS NULL AND EXISTS (
    SELECT FROM public.projects p WHERE p.id = project_id AND p.owner_id = user_id
      AND (p.owner_id = auth.uid() OR public.user_has_edit_access(p.id, auth.uid()))
  ));
REVOKE UPDATE ON public.project_notifications FROM PUBLIC, anon, authenticated;
GRANT UPDATE (is_read) ON public.project_notifications TO authenticated;
REVOKE UPDATE (telegram_chat_id) ON public.profiles FROM PUBLIC, anon, authenticated;

-- Contact numbers entered on profiles or reminders are unverified input.
-- Auth is the authority for consent to receive paid, off-site messages.
CREATE FUNCTION public.verified_notification_phones(p_user_ids uuid[])
RETURNS TABLE (user_id uuid, phone text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.phone::text FROM auth.users u JOIN public.profiles p ON p.id = u.id
  WHERE u.id = ANY(p_user_ids) AND u.phone_confirmed_at IS NOT NULL AND u.phone <> ''
    AND u.deleted_at IS NULL AND NOT p.is_suspended;
$$;
REVOKE ALL ON FUNCTION public.verified_notification_phones(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verified_notification_phones(uuid[]) TO service_role;
