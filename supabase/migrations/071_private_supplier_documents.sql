-- Verification files can include bank records, tax documents, and proof of address.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('supplier-documents', 'supplier-documents', false, 10485760,
        ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE FUNCTION public.can_access_supplier_document(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    CASE WHEN cardinality(storage.foldername(p_name)) = 1
      THEN (storage.foldername(p_name))[1] = auth.uid()::text
      WHEN cardinality(storage.foldername(p_name)) = 2 THEN
        CASE (storage.foldername(p_name))[1]
          WHEN 'applications' THEN EXISTS (
            SELECT FROM public.supplier_applications a
            WHERE a.id::text = (storage.foldername(p_name))[2] AND a.user_id = auth.uid())
          WHEN 'suppliers' THEN EXISTS (
            SELECT FROM public.suppliers s
            WHERE s.id::text = (storage.foldername(p_name))[2] AND s.user_id = auth.uid() AND s.deleted_at IS NULL)
          ELSE false
        END
      ELSE false
    END
  );
$$;
REVOKE ALL ON FUNCTION public.can_access_supplier_document(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_supplier_document(text) TO authenticated;

-- Restrictive policies also constrain any older project-specific Storage grants.
CREATE POLICY "Supplier documents require owner or reviewer to read" ON storage.objects
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id <> 'supplier-documents' OR public.can_access_supplier_document(name) OR public.current_user_is_admin());
CREATE POLICY "Supplier documents require owner to upload" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (bucket_id <> 'supplier-documents' OR public.can_access_supplier_document(name));
CREATE POLICY "Supplier documents cannot be overwritten" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'supplier-documents') WITH CHECK (bucket_id <> 'supplier-documents');
CREATE POLICY "Supplier documents require owner to remove" ON storage.objects
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'supplier-documents' OR public.can_access_supplier_document(name));
CREATE POLICY "Supplier documents deny anonymous access" ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon
  USING (bucket_id <> 'supplier-documents') WITH CHECK (bucket_id <> 'supplier-documents');

CREATE POLICY "Read supplier verification objects" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'supplier-documents' AND (public.can_access_supplier_document(name) OR public.current_user_is_admin()));
CREATE POLICY "Upload supplier verification objects" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'supplier-documents' AND public.can_access_supplier_document(name));
CREATE POLICY "Remove new unregistered supplier verification objects" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'supplier-documents' AND public.can_access_supplier_document(name)
    AND NOT EXISTS (SELECT FROM public.supplier_documents d WHERE d.file_path = name));
CREATE POLICY "Keep registered supplier verification objects" ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'supplier-documents' OR NOT EXISTS (SELECT FROM public.supplier_documents d WHERE d.file_path = name));

ALTER POLICY "Users can upload supplier documents" ON public.supplier_documents
  WITH CHECK (uploaded_by = auth.uid() AND status = 'pending' AND reviewed_by IS NULL
    AND reviewed_at IS NULL AND notes IS NULL AND file_url IS NULL
    AND (
      (supplier_id IS NULL AND application_id IS NOT NULL
        AND storage.foldername(file_path) = ARRAY['applications', application_id::text]
        AND EXISTS (SELECT FROM public.supplier_applications a WHERE a.id = application_id AND a.user_id = auth.uid()))
      OR
      (application_id IS NULL AND supplier_id IS NOT NULL
        AND storage.foldername(file_path) = ARRAY['suppliers', supplier_id::text]
        AND EXISTS (SELECT FROM public.suppliers s WHERE s.id = supplier_id AND s.user_id = auth.uid() AND s.deleted_at IS NULL))
    ));
