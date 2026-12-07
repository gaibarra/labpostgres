-- A conditional FK preserves polymorphic package items while protecting studies.
-- NOT VALID permits old orphaned links to be repaired separately; new writes and
-- deletes are protected immediately, including concurrent requests and direct SQL.
ALTER TABLE public.analysis_package_items
  ADD COLUMN IF NOT EXISTS analysis_ref_id uuid
  GENERATED ALWAYS AS (CASE WHEN item_type = 'analysis' THEN item_id ELSE NULL END) STORED;

CREATE INDEX IF NOT EXISTS idx_package_items_analysis_ref
  ON public.analysis_package_items (analysis_ref_id) WHERE analysis_ref_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.analysis_package_items'::regclass
      AND conname = 'analysis_package_items_analysis_ref_fkey'
  ) THEN
    ALTER TABLE public.analysis_package_items
      ADD CONSTRAINT analysis_package_items_analysis_ref_fkey
      FOREIGN KEY (analysis_ref_id) REFERENCES public.analysis(id)
      ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.analysis_package_items i
    LEFT JOIN public.analysis a ON a.id = i.analysis_ref_id
    WHERE i.analysis_ref_id IS NOT NULL AND a.id IS NULL
  ) THEN
    ALTER TABLE public.analysis_package_items
      VALIDATE CONSTRAINT analysis_package_items_analysis_ref_fkey;
  END IF;
END $$;
