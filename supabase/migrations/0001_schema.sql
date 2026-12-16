-- SMART POS schema. Money is stored as integer minor units (thebe / cents).
-- Every tenant table carries business_id. Never edit applied migrations; add new ones.
create extension if not exists pgcrypto;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- ───────── Tenancy ─────────
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  legal_name text, address text, phone text, email text, tax_number text,
  logo_path text,
  country text not null default 'LS',
  currency text not null default 'LSL' check (currency in ('LSL','ZAR')),
  timezone text not null default 'Africa/Maseru',
  created_by uuid references auth.users(id) on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  address text, phone text, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, name)
);
create table public.terminals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (branch_id, name)
);
create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '', phone text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.platform_admins (user_id uuid primary key references auth.users(id) on delete cascade);

create table public.permissions (key text primary key, description text not null);
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade, -- null = system role
  key text not null, name text not null, is_system boolean not null default false,
  created_at timestamptz not null default now(),
  unique nulls not distinct (business_id, key)
);
create table public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);
create table public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role_id uuid not null references public.roles(id),
  branch_id uuid references public.branches(id) on delete set null, -- null = all branches
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, user_id)
);
create index on public.business_memberships (user_id) where status = 'active';

create table public.business_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  prices_include_tax boolean not null default true,
  -- [{"key":"standard","name":"VAT","rate":15}] – rates are owner-configured, never hardcoded
  tax_rates jsonb not null default '[]'::jsonb,
  default_tax_key text,
  allow_negative_stock boolean not null default false,
  low_stock_threshold numeric(14,3) not null default 5,
  date_format text not null default 'DD/MM/YYYY',
  number_locale text not null default 'en-LS',
  receipt_prefix text not null default 'R',
  receipt_footer text not null default 'Thank you for your purchase!',
  receipt_width_mm int not null default 80 check (receipt_width_mm in (58,80,210)),
  loyalty_enabled boolean not null default false,
  loyalty_points_per_currency_unit numeric(10,4) not null default 1,
  loyalty_point_value_minor bigint not null default 10,
  payment_mode text not null default 'test' check (payment_mode in ('test','live')),
  updated_at timestamptz not null default now()
);

-- ───────── Catalogue & stock ─────────
create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, name)
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid references public.product_categories(id) on delete set null,
  name text not null check (length(trim(name)) between 1 and 160),
  description text, image_path text,
  tax_key text, track_stock boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.products (business_id, category_id);
create index on public.products (business_id, lower(name));
create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null default 'Default', -- e.g. "Large / Red"
  attributes jsonb not null default '{}'::jsonb,
  sku text, barcode text,
  cost_price bigint not null default 0 check (cost_price >= 0),
  price bigint not null check (price >= 0),
  wholesale_price bigint check (wholesale_price >= 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index on public.product_variants (business_id, sku) where sku is not null;
create unique index on public.product_variants (business_id, barcode) where barcode is not null;
create index on public.product_variants (business_id, product_id);

create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  quantity numeric(14,3) not null default 0, -- may only go negative via allow_negative (see stock trigger)
  reorder_level numeric(14,3),
  updated_at timestamptz not null default now(),
  unique (branch_id, variant_id)
);
create index on public.inventory (business_id, variant_id);
create table public.stock_movements ( -- append-only ledger
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  variant_id uuid not null references public.product_variants(id),
  movement_type text not null check (movement_type in
    ('sale','refund','purchase_receipt','adjustment','transfer_out','transfer_in','stocktake','opening','return_to_supplier')),
  quantity_delta numeric(14,3) not null check (quantity_delta <> 0),
  quantity_after numeric(14,3),
  allow_negative boolean not null default false, -- set only by reconciliation of offline sales
  reference_type text, reference_id uuid, note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index on public.stock_movements (business_id, variant_id, created_at desc);
create index on public.stock_movements (business_id, branch_id, created_at desc);

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  from_branch_id uuid not null references public.branches(id),
  to_branch_id uuid not null references public.branches(id),
  status text not null default 'draft' check (status in ('draft','in_transit','received','cancelled')),
  items jsonb not null default '[]'::jsonb, note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (from_branch_id <> to_branch_id)
);
create table public.stocktakes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  status text not null default 'open' check (status in ('open','completed','cancelled')),
  counts jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(), completed_at timestamptz
);

-- ───────── Parties ─────────
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  phone text, email text, address text, notes text,
  loyalty_points bigint not null default 0 check (loyalty_points >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  credit_limit bigint not null default 0 check (credit_limit >= 0),
  balance bigint not null default 0, -- outstanding amount owed by customer
  archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.customers (business_id, lower(name));
create unique index on public.customers (business_id, phone) where phone is not null;
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 160),
  contact_person text, phone text, email text, address text, notes text,
  balance bigint not null default 0, -- outstanding amount we owe supplier
  archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ───────── Purchasing ─────────
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  supplier_id uuid not null references public.suppliers(id),
  po_number text not null,
  status text not null default 'draft' check (status in ('draft','ordered','partially_received','received','cancelled')),
  supplier_invoice_number text, expected_at date, total bigint not null default 0 check (total >= 0),
  amount_paid bigint not null default 0 check (amount_paid >= 0), notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, po_number)
);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id),
  quantity_ordered numeric(14,3) not null check (quantity_ordered > 0),
  quantity_received numeric(14,3) not null default 0 check (quantity_received >= 0),
  unit_cost bigint not null check (unit_cost >= 0)
);

-- ───────── Cash registers ─────────
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  terminal_id uuid references public.terminals(id),
  cashier_id uuid not null references auth.users(id),
  status text not null default 'open' check (status in ('open','closed')),
  opening_balance bigint not null check (opening_balance >= 0),
  expected_cash bigint, actual_cash bigint, discrepancy bigint,
  opened_at timestamptz not null default now(), closed_at timestamptz, notes text
);
create unique index on public.shifts (terminal_id) where status = 'open' and terminal_id is not null;
create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  shift_id uuid not null references public.shifts(id),
  kind text not null check (kind in ('cash_in','cash_out','sale','refund')),
  amount bigint not null check (amount > 0), reason text,
  created_by uuid references auth.users(id), created_at timestamptz not null default now()
);

-- ───────── Sales ─────────
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  terminal_id uuid references public.terminals(id),
  shift_id uuid references public.shifts(id),
  customer_id uuid references public.customers(id),
  cashier_id uuid not null references auth.users(id),
  client_sale_id uuid not null,            -- generated on the device: idempotency key
  receipt_number text,
  status text not null default 'draft' check (status in
    ('draft','suspended','completed','cancelled','partially_refunded','refunded')),
  currency text not null,
  prices_include_tax boolean not null,
  subtotal bigint not null default 0, discount_total bigint not null default 0,
  tax_total bigint not null default 0, total bigint not null default 0 check (total >= 0),
  amount_paid bigint not null default 0, balance_due bigint not null default 0,
  is_test boolean not null default false,
  stock_conflict boolean not null default false,  -- offline sale that exceeded server stock
  offline_created_at timestamptz, completed_at timestamptz, notes text,
  cancelled_by uuid references auth.users(id), cancel_reason text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (business_id, client_sale_id),
  unique (business_id, receipt_number)
);
create index on public.sales (business_id, branch_id, completed_at desc);
create index on public.sales (business_id, customer_id);
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  variant_id uuid references public.product_variants(id), -- null for custom items
  name_snapshot text not null, sku_snapshot text,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price bigint not null check (unit_price >= 0), cost_price bigint not null default 0,
  discount bigint not null default 0 check (discount >= 0),
  tax_rate numeric(6,3) not null default 0, tax_amount bigint not null default 0,
  line_total bigint not null, is_custom boolean not null default false
);
create index on public.sale_items (sale_id);
create index on public.sale_items (business_id, variant_id);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  method text not null check (method in ('cash','card','mobile_money','bank_transfer','customer_credit','voucher')),
  provider text not null default 'manual',
  status text not null default 'pending' check (status in ('pending','confirmed','failed','refunded')),
  amount bigint not null check (amount > 0),
  reference text, provider_payload jsonb,
  is_test boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(), confirmed_at timestamptz
);
create index on public.payments (sale_id);
create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null references public.sales(id),
  amount bigint not null check (amount > 0), method text not null,
  reason text not null, items jsonb not null default '[]'::jsonb,
  restock boolean not null default true,
  approved_by uuid references auth.users(id), created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id),
  sale_id uuid references public.sales(id),
  points bigint not null check (points <> 0),
  kind text not null check (kind in ('earn','redeem','adjust','expire')),
  note text, created_at timestamptz not null default now()
);
create table public.vouchers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  code text not null, initial_value bigint not null check (initial_value > 0),
  balance bigint not null check (balance >= 0), expires_at date,
  status text not null default 'active' check (status in ('active','redeemed','expired','void')),
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  unique (business_id, code)
);
create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null, kind text not null check (kind in ('percent','fixed')),
  value numeric(12,2) not null check (value > 0),
  applies_to jsonb not null default '{}'::jsonb,
  starts_at timestamptz, ends_at timestamptz, is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ───────── Expenses ─────────
create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null, unique (business_id, name)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id),
  category_id uuid references public.expense_categories(id),
  description text not null, amount bigint not null check (amount > 0),
  expense_date date not null default current_date,
  payment_method text not null default 'cash',
  receipt_path text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_by uuid references auth.users(id), approved_by uuid references auth.users(id), approved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.expenses (business_id, expense_date);

-- ───────── Platform ─────────
create table public.audit_logs (
  id bigint generated always as identity primary key,
  business_id uuid references public.businesses(id) on delete set null,
  actor_id uuid, action text not null, entity_type text not null, entity_id text,
  old_data jsonb, new_data jsonb, created_at timestamptz not null default now()
);
create index on public.audit_logs (business_id, created_at desc);
create table public.synchronization_records (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  terminal_id uuid references public.terminals(id),
  client_id uuid not null,            -- idempotency key (e.g. client_sale_id)
  entity_type text not null,
  status text not null check (status in ('applied','duplicate','conflict','rejected')),
  detail jsonb, received_at timestamptz not null default now(),
  unique (business_id, entity_type, client_id)
);
create table public.receipt_counters (
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  last_value bigint not null default 0, primary key (business_id, branch_id)
);

-- updated_at triggers
do $$ declare t text; begin
  foreach t in array array['businesses','branches','terminals','users','business_memberships','product_categories',
    'products','product_variants','stock_transfers','customers','suppliers','purchases','sales','expenses'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop; end $$;
