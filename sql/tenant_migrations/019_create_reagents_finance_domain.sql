CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  contact_name text,
  email text,
  phone text,
  payment_terms_days int,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_suppliers_name_ci ON suppliers (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_suppliers_is_active ON suppliers (is_active);

CREATE TABLE IF NOT EXISTS reagents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  catalog_code text,
  presentation text,
  unit text NOT NULL DEFAULT 'unidad',
  min_stock numeric(14,3) NOT NULL DEFAULT 0,
  storage_conditions text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_reagents_name_ci ON reagents (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_reagents_is_active ON reagents (is_active);

CREATE TABLE IF NOT EXISTS reagent_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reagent_id uuid NOT NULL REFERENCES reagents(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  lot_number text NOT NULL,
  expiry_date date,
  unit_cost numeric(14,4) NOT NULL DEFAULT 0,
  quantity_received numeric(14,3) NOT NULL DEFAULT 0,
  quantity_available numeric(14,3) NOT NULL DEFAULT 0,
  received_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT ck_reagent_lots_qty_non_negative CHECK (quantity_received >= 0 AND quantity_available >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_reagent_lot_key ON reagent_lots (reagent_id, lot_number, COALESCE(expiry_date, DATE '2099-12-31'));
CREATE INDEX IF NOT EXISTS idx_reagent_lots_reagent ON reagent_lots (reagent_id);
CREATE INDEX IF NOT EXISTS idx_reagent_lots_expiry ON reagent_lots (expiry_date);

CREATE TABLE IF NOT EXISTS reagent_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  invoice_number text,
  status text NOT NULL DEFAULT 'pending',
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  total_amount numeric(14,2) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT ck_reagent_purchase_status CHECK (status IN ('pending','partial','paid','cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_reagent_purchases_supplier ON reagent_purchases (supplier_id);
CREATE INDEX IF NOT EXISTS idx_reagent_purchases_date ON reagent_purchases (purchase_date);
CREATE INDEX IF NOT EXISTS idx_reagent_purchases_status ON reagent_purchases (status);

CREATE TABLE IF NOT EXISTS reagent_purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES reagent_purchases(id) ON DELETE CASCADE,
  reagent_id uuid NOT NULL REFERENCES reagents(id) ON DELETE RESTRICT,
  lot_number text NOT NULL,
  expiry_date date,
  quantity numeric(14,3) NOT NULL,
  unit_cost numeric(14,4) NOT NULL,
  line_total numeric(14,2) NOT NULL,
  notes text,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT ck_reagent_purchase_items_quantity CHECK (quantity > 0),
  CONSTRAINT ck_reagent_purchase_items_unit_cost CHECK (unit_cost >= 0),
  CONSTRAINT ck_reagent_purchase_items_line_total CHECK (line_total >= 0)
);

CREATE INDEX IF NOT EXISTS idx_reagent_purchase_items_purchase ON reagent_purchase_items (purchase_id);
CREATE INDEX IF NOT EXISTS idx_reagent_purchase_items_reagent ON reagent_purchase_items (reagent_id);

CREATE TABLE IF NOT EXISTS reagent_inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reagent_id uuid NOT NULL REFERENCES reagents(id) ON DELETE RESTRICT,
  lot_id uuid REFERENCES reagent_lots(id) ON DELETE SET NULL,
  movement_type text NOT NULL,
  quantity numeric(14,3) NOT NULL,
  unit_cost numeric(14,4),
  movement_date timestamptz NOT NULL DEFAULT now(),
  reference_type text,
  reference_id uuid,
  notes text,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT ck_reagent_inventory_movement_type CHECK (movement_type IN ('in','out','adjustment','waste','return')),
  CONSTRAINT ck_reagent_inventory_quantity_positive CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_reagent_inventory_movements_reagent ON reagent_inventory_movements (reagent_id);
CREATE INDEX IF NOT EXISTS idx_reagent_inventory_movements_lot ON reagent_inventory_movements (lot_id);
CREATE INDEX IF NOT EXISTS idx_reagent_inventory_movements_date ON reagent_inventory_movements (movement_date);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  purchase_id uuid REFERENCES reagent_purchases(id) ON DELETE SET NULL,
  amount numeric(14,2) NOT NULL,
  payment_date timestamptz NOT NULL DEFAULT now(),
  method text,
  notes text,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT ck_supplier_payments_amount_positive CHECK (amount > 0)
);

CREATE INDEX IF NOT EXISTS idx_supplier_payments_supplier ON supplier_payments (supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_purchase ON supplier_payments (purchase_id);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_date ON supplier_payments (payment_date);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='roles_permissions') THEN
    UPDATE roles_permissions
    SET permissions = jsonb_set(
      COALESCE(permissions, '{}'::jsonb),
      '{finance}',
      to_jsonb(ARRAY[
        'access_income_report','access_expense_tracking','manage_expenses','access_accounts_receivable','manage_payments','access_invoicing',
        'read','create_expense','update_expense','delete_expense','create_payment',
        'read_suppliers','manage_suppliers','read_reagents','manage_reagents',
        'read_purchases','manage_purchases','read_inventory','manage_inventory'
      ]::text[]),
      true
    )
    WHERE role_name = 'Administrador';

    UPDATE roles_permissions
    SET permissions = jsonb_set(
      COALESCE(permissions, '{}'::jsonb),
      '{finance}',
      to_jsonb(ARRAY[
        'access_accounts_receivable','manage_payments',
        'read','create_payment',
        'read_suppliers','read_reagents','read_purchases','read_inventory'
      ]::text[]),
      true
    )
    WHERE role_name = 'Recepcionista';
  END IF;
END$$;
