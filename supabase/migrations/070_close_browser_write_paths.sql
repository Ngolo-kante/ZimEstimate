-- Historical demo credentials must never grant access to a deployed database.
UPDATE public.profiles p
SET tier = 'free', user_type = 'builder', is_suspended = true,
    suspended_at = now(), suspension_reason = 'Retired seeded test account'
FROM auth.users u
WHERE p.id = u.id
  AND lower(u.email) IN ('admin@zimestimate.test', 'supplier@zimestimate.test', 'builder@zimestimate.test');

UPDATE auth.users
SET encrypted_password = NULL, banned_until = 'infinity', updated_at = now()
WHERE lower(email) IN ('admin@zimestimate.test', 'supplier@zimestimate.test', 'builder@zimestimate.test');

DELETE FROM auth.sessions s USING auth.users u
WHERE s.user_id = u.id
  AND lower(u.email) IN ('admin@zimestimate.test', 'supplier@zimestimate.test', 'builder@zimestimate.test');

-- The public forms validate and rate-limit these inserts. Keep admin ticket
-- operations and recipient status updates through their existing policies.
DROP POLICY IF EXISTS "Users can create own tickets" ON public.support_tickets;
DROP POLICY IF EXISTS "Users can update own tickets" ON public.support_tickets;
DROP POLICY IF EXISTS "Builders can create contact requests" ON public.contact_requests;
REVOKE INSERT, UPDATE ON public.contact_requests FROM PUBLIC, anon, authenticated;
GRANT UPDATE (status, updated_at) ON public.contact_requests TO authenticated;

-- Browser writes to the delivery queue could impersonate app notifications.
-- Hold pending rows from before this change since their provenance is unknown.
REVOKE INSERT, UPDATE, DELETE ON public.notification_deliveries FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Users can create own notification deliveries" ON public.notification_deliveries;
DROP POLICY IF EXISTS "Users can update own notification deliveries" ON public.notification_deliveries;
ALTER TABLE public.notification_deliveries DROP CONSTRAINT IF EXISTS notification_deliveries_status_check;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_status_check
  CHECK (status IN ('queued', 'processing', 'sent', 'failed', 'held'));
UPDATE public.notification_deliveries SET status = 'held' WHERE status = 'queued';

-- Supplier applicants control contact details and business information only.
-- The admin UI and the privileged approval/rejection functions can still vet applications.
ALTER POLICY "Users can create applications" ON public.supplier_applications
  WITH CHECK (auth.uid() = user_id AND status = 'pending' AND reviewed_by IS NULL
    AND reviewed_at IS NULL AND rejection_reason IS NULL AND notes IS NULL);

CREATE FUNCTION public.protect_supplier_review_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.current_user_is_admin() THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'suppliers' THEN
    IF (NEW.id, NEW.user_id, NEW.is_trusted, NEW.rating, NEW.verification_status,
        NEW.verified_at, NEW.verification_expires_at, NEW.deleted_at, NEW.created_at)
       IS DISTINCT FROM
       (OLD.id, OLD.user_id, OLD.is_trusted, OLD.rating, OLD.verification_status,
        OLD.verified_at, OLD.verification_expires_at, OLD.deleted_at, OLD.created_at) THEN
      RAISE EXCEPTION 'Supplier verification fields require admin access' USING ERRCODE = '42501';
    END IF;
  ELSIF (NEW.id, NEW.status, NEW.reviewed_by, NEW.reviewed_at, NEW.rejection_reason, NEW.notes, NEW.created_at)
        IS DISTINCT FROM
        (OLD.id, OLD.status, OLD.reviewed_by, OLD.reviewed_at, OLD.rejection_reason, OLD.notes, OLD.created_at) THEN
    RAISE EXCEPTION 'Application review fields require admin access' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protect_supplier_review_fields BEFORE UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.protect_supplier_review_fields();
CREATE TRIGGER protect_application_review_fields BEFORE UPDATE ON public.supplier_applications
  FOR EACH ROW EXECUTE FUNCTION public.protect_supplier_review_fields();
REVOKE ALL ON FUNCTION public.protect_supplier_review_fields() FROM PUBLIC, anon, authenticated;

-- Build supplier status notifications from the actual database transition and
-- deliver to the account address. The application contact details are unverified.
CREATE FUNCTION public.queue_supplier_application_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  template text;
  title text;
  body text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = NEW.user_id AND p.notify_email AND NOT p.is_suspended) THEN
    RETURN NEW;
  END IF;

  CASE NEW.status
    WHEN 'pending' THEN
      template := 'supplier_application_submitted';
      title := 'We received your supplier application';
      body := 'ZimEstimate received your application. Our team will review your documents.';
    WHEN 'under_review' THEN
      template := 'supplier_application_under_review';
      title := 'Your supplier application is under review';
      body := 'We will notify you once verification is complete.';
    WHEN 'approved' THEN
      template := 'supplier_application_approved';
      title := 'Your supplier application was approved';
      body := 'You can now access your supplier dashboard.';
    WHEN 'rejected' THEN
      template := 'supplier_application_rejected';
      title := 'Update on your supplier application';
      body := 'We could not approve your application. Open your supplier dashboard for details.';
    ELSE RETURN NEW;
  END CASE;
  INSERT INTO public.notification_deliveries (user_id, channel, template_key, payload)
  VALUES (NEW.user_id, 'email', template, jsonb_build_object('title', title, 'body', body));
  RETURN NEW;
END;
$$;
CREATE TRIGGER queue_supplier_application_email
  AFTER INSERT OR UPDATE OF status ON public.supplier_applications
  FOR EACH ROW EXECUTE FUNCTION public.queue_supplier_application_email();
REVOKE ALL ON FUNCTION public.queue_supplier_application_email() FROM PUBLIC, anon, authenticated;
