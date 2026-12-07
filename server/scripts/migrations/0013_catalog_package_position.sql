-- Preserve the component order from the Hematos master catalog in new tenants.
ALTER TABLE public.analysis_package_items ADD COLUMN IF NOT EXISTS position integer;
