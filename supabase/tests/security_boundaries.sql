-- Run against a disposable database migrated through 072. All fixtures roll back.
BEGIN;
INSERT INTO auth.users (id, email, phone, phone_confirmed_at) VALUES
  ('54e0c844-6601-4fde-8fb1-7420612a58d3', 'audit-owner@example.invalid', '263771000001', now()),
  ('84a10610-6b48-49c9-b07f-89af9d18e19f', 'audit-other@example.invalid', '263771000002', NULL),
  ('c9ad4ca8-f133-4cde-b16b-4d8ca2297720', 'audit-reviewer@example.invalid', NULL, NULL);
UPDATE public.profiles SET tier = 'admin' WHERE id = 'c9ad4ca8-f133-4cde-b16b-4d8ca2297720';
INSERT INTO public.suppliers (id, user_id, name)
VALUES ('088c1bf2-d17e-4bb3-b976-3b5615229b64', '84a10610-6b48-49c9-b07f-89af9d18e19f', 'Test supplier');

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '54e0c844-6601-4fde-8fb1-7420612a58d3';
INSERT INTO public.supplier_applications (id, user_id, business_name)
VALUES ('bc925ad3-b1ca-4d4e-afb7-8db367f208ef', auth.uid(), 'Example supplier');
INSERT INTO storage.objects (bucket_id, name)
VALUES ('supplier-documents', 'applications/bc925ad3-b1ca-4d4e-afb7-8db367f208ef/licence.pdf');
INSERT INTO public.supplier_documents (application_id, document_type, file_path, uploaded_by)
VALUES ('bc925ad3-b1ca-4d4e-afb7-8db367f208ef', 'business_license',
        'applications/bc925ad3-b1ca-4d4e-afb7-8db367f208ef/licence.pdf', auth.uid());
INSERT INTO public.projects (id, owner_id, name)
VALUES ('494c95d5-6233-4d88-a6e7-3387d7a33a19', auth.uid(), 'Test project');
INSERT INTO public.rfq_requests (id, project_id, user_id)
VALUES ('53da2e98-2b4d-42a2-aa7a-3718c4d15dd0', '494c95d5-6233-4d88-a6e7-3387d7a33a19', auth.uid());
INSERT INTO public.rfq_recipients (rfq_id, supplier_id)
VALUES ('53da2e98-2b4d-42a2-aa7a-3718c4d15dd0', '088c1bf2-d17e-4bb3-b976-3b5615229b64');
DO $test$
DECLARE
  rfq uuid := '53da2e98-2b4d-42a2-aa7a-3718c4d15dd0';
  requests jsonb := '[{"user_id":"84a10610-6b48-49c9-b07f-89af9d18e19f","channel":"email","payload":{"title":"Caller supplied"}},
    {"user_id":"c9ad4ca8-f133-4cde-b16b-4d8ca2297720","channel":"email"}]';
BEGIN
  IF NOT EXISTS (SELECT FROM storage.objects WHERE bucket_id = 'supplier-documents') THEN
    RAISE EXCEPTION 'The owner must be able to download their document';
  END IF;
  IF NOT EXISTS (SELECT FROM public.notification_deliveries WHERE template_key = 'supplier_application_submitted') THEN
    RAISE EXCEPTION 'Application submission must still queue a confirmation';
  END IF;
  IF public.log_rfq_supplier_notifications(rfq, requests) <> 1 THEN
    RAISE EXCEPTION 'RFQ notifications must go only to actual recipients';
  END IF;
  IF public.log_rfq_supplier_notifications(rfq, requests) <> 0 THEN
    RAISE EXCEPTION 'A repeated request queued another delivery';
  END IF;
  IF has_table_privilege(current_user, 'public.notification_deliveries', 'INSERT, UPDATE')
     OR has_table_privilege(current_user, 'public.contact_requests', 'INSERT')
     OR has_column_privilege(current_user, 'public.profiles', 'telegram_chat_id', 'UPDATE')
     OR has_function_privilege(current_user, 'public.verified_notification_phones(uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'The browser can still change privileged delivery data';
  END IF;
  BEGIN
    UPDATE public.supplier_applications SET reviewed_by = auth.uid(), reviewed_at = now() WHERE user_id = auth.uid();
    RAISE EXCEPTION 'The applicant could write their review fields';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.support_tickets (user_id, subject, description) VALUES (auth.uid(), 'Test', 'Example');
    RAISE EXCEPTION 'The browser could bypass support intake';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$test$;

SET LOCAL request.jwt.claim.sub = '84a10610-6b48-49c9-b07f-89af9d18e19f';
INSERT INTO public.rfq_quotes (id, rfq_id, supplier_id)
VALUES ('ae829573-7e94-402a-b274-e776edfeff18', '53da2e98-2b4d-42a2-aa7a-3718c4d15dd0', '088c1bf2-d17e-4bb3-b976-3b5615229b64');
UPDATE public.rfq_recipients SET status = 'quoted' WHERE rfq_id = '53da2e98-2b4d-42a2-aa7a-3718c4d15dd0';
DO $test$
BEGIN
  IF EXISTS (SELECT FROM storage.objects WHERE bucket_id = 'supplier-documents') THEN
    RAISE EXCEPTION 'A different account could read the document';
  END IF;
  IF NOT EXISTS (SELECT FROM public.notification_deliveries WHERE template_key = 'rfq_received' AND payload->>'title' = 'New quote request') THEN
    RAISE EXCEPTION 'The notification payload must be built by the database';
  END IF;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('supplier-documents', 'applications/bc925ad3-b1ca-4d4e-afb7-8db367f208ef/other.pdf');
    RAISE EXCEPTION 'A different account could upload to the application';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$test$;

SET LOCAL request.jwt.claim.sub = '54e0c844-6601-4fde-8fb1-7420612a58d3';
UPDATE public.rfq_quotes SET status = 'accepted' WHERE id = 'ae829573-7e94-402a-b274-e776edfeff18';
UPDATE public.rfq_requests SET status = 'accepted', accepted_quote_id = 'ae829573-7e94-402a-b274-e776edfeff18'
WHERE id = '53da2e98-2b4d-42a2-aa7a-3718c4d15dd0';

SET LOCAL request.jwt.claim.sub = 'c9ad4ca8-f133-4cde-b16b-4d8ca2297720';
DO $test$
BEGIN
  IF NOT EXISTS (SELECT FROM storage.objects WHERE bucket_id = 'supplier-documents') THEN
    RAISE EXCEPTION 'The reviewer must be able to download the document';
  END IF;
END;
$test$;

RESET ROLE;
DO $test$
BEGIN
  IF NOT EXISTS (SELECT FROM storage.buckets WHERE id = 'supplier-documents' AND public = false) THEN
    RAISE EXCEPTION 'The supplier document bucket must be private';
  END IF;
  IF NOT EXISTS (SELECT FROM public.notification_deliveries WHERE template_key = 'quote_submitted')
     OR NOT EXISTS (SELECT FROM public.notification_deliveries WHERE template_key = 'quote_accepted') THEN
    RAISE EXCEPTION 'The RFQ workflow must still queue both quote updates';
  END IF;
  IF (SELECT count(*) FROM public.verified_notification_phones(ARRAY[
        '54e0c844-6601-4fde-8fb1-7420612a58d3'::uuid, '84a10610-6b48-49c9-b07f-89af9d18e19f'::uuid
      ])) <> 1 THEN
    RAISE EXCEPTION 'Only the verified account phone may receive paid messages';
  END IF;
END;
$test$;
ROLLBACK;
