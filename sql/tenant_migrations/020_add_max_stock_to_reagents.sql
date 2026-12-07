ALTER TABLE reagents
  ADD COLUMN IF NOT EXISTS max_stock numeric(14,3) NOT NULL DEFAULT 0;

ALTER TABLE reagents
  ADD CONSTRAINT ck_reagents_max_stock_non_negative
  CHECK (max_stock >= 0)
  NOT VALID;

ALTER TABLE reagents
  ADD CONSTRAINT ck_reagents_stock_levels
  CHECK (max_stock >= min_stock)
  NOT VALID;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_schema='public' AND table_name='reagents' AND constraint_name='ck_reagents_max_stock_non_negative'
  ) THEN
    ALTER TABLE reagents VALIDATE CONSTRAINT ck_reagents_max_stock_non_negative;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_schema='public' AND table_name='reagents' AND constraint_name='ck_reagents_stock_levels'
  ) THEN
    ALTER TABLE reagents VALIDATE CONSTRAINT ck_reagents_stock_levels;
  END IF;
END$$;
