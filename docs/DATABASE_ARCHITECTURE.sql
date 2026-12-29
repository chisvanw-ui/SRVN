-- ============================================================================
-- SUNRISE BUSINESS OS — ISOLATED QA POSTGRESQL / SUPABASE SCHEMA PROPOSAL
-- Status: PROPOSED FOR ISOLATED QA ONLY (DO NOT APPLY TO PRODUCTION DIRECTLY)
-- Preserves accounting precision (NUMERIC), RBAC, RLS, and idempotency keys.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Organization & RBAC
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  monthly_target_usd NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY, -- references auth.users(id) in Supabase
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN (
    'super_admin','executive_director','sales_manager',
    'sales_executive','pricing_ops','finance_controller'
  )),
  department_id UUID REFERENCES departments(id),
  commission_rate NUMERIC(5,4) NOT NULL DEFAULT 0.0800,
  mfa_enabled BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. CRM & Customer 360
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  company_name TEXT NOT NULL,
  tax_code TEXT,
  industry TEXT,
  segment TEXT NOT NULL CHECK (segment IN ('VIP','ENTERPRISE','GROWTH','SMB')),
  stage TEXT NOT NULL CHECK (stage IN ('NEW','QUALIFIED','PROPOSAL','NEGOTIATION','WON','LOST')),
  owner_id UUID REFERENCES user_profiles(id),
  credit_limit_usd NUMERIC(14,2) NOT NULL DEFAULT 0,
  payment_term_days INTEGER NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Pricing & Carrier Tariffs
CREATE TABLE IF NOT EXISTS carriers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  carrier_type TEXT NOT NULL CHECK (carrier_type IN ('OCEAN','AIR','TRUCKING')),
  scac TEXT,
  on_time_rate NUMERIC(5,2) NOT NULL DEFAULT 90.00
);

CREATE TABLE IF NOT EXISTS freight_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('OCEAN_FCL','OCEAN_LCL','AIR','INLAND')),
  carrier_id UUID REFERENCES carriers(id),
  pol TEXT NOT NULL,
  pod TEXT NOT NULL,
  container_type TEXT,
  currency TEXT NOT NULL DEFAULT 'USD',
  base_buy_rate NUMERIC(14,2) NOT NULL,
  base_sell_rate NUMERIC(14,2) NOT NULL,
  surcharges_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  valid_from DATE NOT NULL,
  valid_to DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Quotations & Versioning
CREATE TABLE IF NOT EXISTS quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_no TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  customer_id UUID NOT NULL REFERENCES customers(id),
  sales_owner_id UUID NOT NULL REFERENCES user_profiles(id),
  mode TEXT NOT NULL,
  incoterm TEXT NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'PERCENT',
  discount_value NUMERIC(12,2) NOT NULL DEFAULT 0,
  commission_rate NUMERIC(5,4) NOT NULL DEFAULT 0.0800,
  overhead_usd NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN (
    'DRAFT','PENDING_APPROVAL','APPROVED','SENT','WON','LOST','REJECTED'
  )),
  options_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  versions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  approved_by UUID REFERENCES user_profiles(id),
  approved_at TIMESTAMPTZ,
  valid_until DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Shipments with Strict Idempotency Constraint
CREATE TABLE IF NOT EXISTS shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_no TEXT NOT NULL UNIQUE,
  booking_no TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE, -- Prevents duplicate quote-to-shipment conversion
  source_quote_id UUID REFERENCES quotations(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  sales_owner_id UUID NOT NULL REFERENCES user_profiles(id),
  mode TEXT NOT NULL,
  pol TEXT NOT NULL,
  pod TEXT NOT NULL,
  etd DATE,
  eta DATE,
  teu NUMERIC(8,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  profit_approved BOOLEAN NOT NULL DEFAULT false,
  profit_approved_by UUID REFERENCES user_profiles(id),
  profit_approved_at TIMESTAMPTZ,
  -- Maker-Checker database invariant: Approver cannot equal Sales Owner
  CONSTRAINT chk_profit_maker_checker CHECK (
    profit_approved = false OR profit_approved_by IS DISTINCT FROM sales_owner_id
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Invoices & Payments
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no TEXT NOT NULL UNIQUE,
  invoice_type TEXT NOT NULL CHECK (invoice_type IN ('AR','AP')),
  shipment_id UUID NOT NULL REFERENCES shipments(id),
  currency TEXT NOT NULL DEFAULT 'USD',
  amount_usd NUMERIC(14,2) NOT NULL CHECK (amount_usd >= 0),
  paid_usd NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (paid_usd >= 0 AND paid_usd <= amount_usd),
  due_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFT','ISSUED','PARTIAL','PAID','OVERDUE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Immutable Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id UUID REFERENCES user_profiles(id),
  actor_role TEXT NOT NULL,
  module TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'INFO'
);

-- Enable Row Level Security (RLS) across all enterprise tables
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Example Policy: Finance & Executive Roles read all invoices; Sales cannot read Finance ledger
CREATE POLICY invoices_finance_read ON invoices
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.id = auth.uid()
        AND up.role IN ('super_admin','executive_director','finance_controller')
    )
  );

-- Example Policy: Audit logs are append-only (no UPDATE or DELETE permitted)
CREATE POLICY audit_logs_insert_only ON audit_logs
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
