-- Permissions, tenant isolation, RLS, ledger + audit triggers, registration RPC.

-- ───────── Permission catalogue & system roles ─────────
insert into public.permissions (key, description) values
 ('products.manage','Create, edit and archive products and categories'),
 ('inventory.adjust','Adjust stock, transfer stock, run stocktakes'),
 ('sales.create','Ring up sales at the POS'),
 ('sales.discount','Apply discounts at the POS'),
 ('sales.custom_item','Add custom (non-catalogue) items to a sale'),
 ('sales.cancel','Cancel completed sales'),
 ('sales.refund','Issue refunds'),
 ('customers.manage','Create and edit customers'),
 ('suppliers.manage','Create and edit suppliers'),
 ('purchases.manage','Create purchase orders and receive goods'),
 ('expenses.create','Record expenses'),
 ('expenses.approve','Approve or reject expenses'),
 ('reports.view','View reports and dashboard'),
 ('finance.view','View profit, cost and tax figures'),
 ('shifts.operate','Open and close own cash register shift'),
 ('shifts.manage','View and close any shift'),
 ('staff.manage','Invite staff and change roles'),
 ('settings.manage','Change business, branch, tax and printer settings'),
 ('audit.view','View the audit log'),
 ('vouchers.manage','Issue gift vouchers'),
 ('data.export','Export data to PDF, Excel and CSV')
on conflict do nothing;

insert into public.roles (business_id, key, name, is_system) values
 (null,'owner','Business Owner',true), (null,'manager','Store Manager',true),
 (null,'cashier','Cashier',true), (null,'inventory_manager','Inventory Manager',true),
 (null,'accountant','Accountant',true)
on conflict do nothing;

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r cross join public.permissions p
where r.business_id is null and r.key = 'owner';

insert into public.role_permissions (role_id, permission_key)
select r.id, x.perm from public.roles r join (values
 ('manager','products.manage'),('manager','inventory.adjust'),('manager','sales.create'),('manager','sales.discount'),
 ('manager','sales.custom_item'),('manager','sales.cancel'),('manager','sales.refund'),('manager','customers.manage'),
 ('manager','suppliers.manage'),('manager','purchases.manage'),('manager','expenses.create'),('manager','expenses.approve'),
 ('manager','reports.view'),('manager','finance.view'),('manager','shifts.operate'),('manager','shifts.manage'),
 ('manager','audit.view'),('manager','vouchers.manage'),('manager','data.export'),
 ('cashier','sales.create'),('cashier','customers.manage'),('cashier','shifts.operate'),
 ('inventory_manager','products.manage'),('inventory_manager','inventory.adjust'),('inventory_manager','suppliers.manage'),
 ('inventory_manager','purchases.manage'),('inventory_manager','reports.view'),
 ('accountant','reports.view'),('accountant','finance.view'),('accountant','expenses.create'),
 ('accountant','expenses.approve'),('accountant','data.export')
) as x(role_key, perm) on r.key = x.role_key and r.business_id is null;

-- ───────── Tenant helper functions (SECURITY DEFINER: bypass RLS safely) ─────────
create function public.user_business_ids() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select business_id from public.business_memberships where user_id = auth.uid() and status = 'active' $$;

create function public.has_permission(p_business uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.business_memberships m
    join public.role_permissions rp on rp.role_id = m.role_id
    where m.user_id = auth.uid() and m.business_id = p_business and m.status = 'active' and rp.permission_key = p_perm) $$;

create function public.is_business_owner(p_business uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.business_memberships m join public.roles r on r.id = m.role_id
    where m.user_id = auth.uid() and m.business_id = p_business and m.status = 'active' and r.key = 'owner') $$;

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

revoke all on function public.user_business_ids(), public.has_permission(uuid,text),
  public.is_business_owner(uuid), public.is_platform_admin() from public, anon;
grant execute on function public.user_business_ids(), public.has_permission(uuid,text),
  public.is_business_owner(uuid), public.is_platform_admin() to authenticated;

-- ───────── Composite FKs: a row can never reference another tenant's row ─────────
do $$ declare t text; begin
  foreach t in array array['branches','product_categories','products','product_variants','customers','suppliers',
    'purchases','shifts','sales','terminals'] loop
    execute format('alter table public.%I add constraint %I unique (id, business_id)', t, t || '_id_business_uq');
  end loop; end $$;

alter table public.terminals add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.business_memberships add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.products add foreign key (category_id, business_id) references public.product_categories (id, business_id);
alter table public.product_variants add foreign key (product_id, business_id) references public.products (id, business_id);
alter table public.inventory add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.inventory add foreign key (variant_id, business_id) references public.product_variants (id, business_id);
alter table public.stock_movements add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.stock_movements add foreign key (variant_id, business_id) references public.product_variants (id, business_id);
alter table public.purchases add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.purchases add foreign key (supplier_id, business_id) references public.suppliers (id, business_id);
alter table public.purchase_items add foreign key (purchase_id, business_id) references public.purchases (id, business_id);
alter table public.purchase_items add foreign key (variant_id, business_id) references public.product_variants (id, business_id);
alter table public.shifts add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.cash_movements add foreign key (shift_id, business_id) references public.shifts (id, business_id);
alter table public.sales add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.sales add foreign key (customer_id, business_id) references public.customers (id, business_id);
alter table public.sales add foreign key (shift_id, business_id) references public.shifts (id, business_id);
alter table public.sales add foreign key (terminal_id, business_id) references public.terminals (id, business_id);
alter table public.sale_items add foreign key (sale_id, business_id) references public.sales (id, business_id);
alter table public.sale_items add foreign key (variant_id, business_id) references public.product_variants (id, business_id);
alter table public.payments add foreign key (sale_id, business_id) references public.sales (id, business_id);
alter table public.refunds add foreign key (sale_id, business_id) references public.sales (id, business_id);
alter table public.loyalty_transactions add foreign key (customer_id, business_id) references public.customers (id, business_id);
alter table public.expenses add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.stock_transfers add foreign key (from_branch_id, business_id) references public.branches (id, business_id);
alter table public.stock_transfers add foreign key (to_branch_id, business_id) references public.branches (id, business_id);
alter table public.stocktakes add foreign key (branch_id, business_id) references public.branches (id, business_id);
alter table public.expenses add constraint expenses_category_fk foreign key (category_id) references public.expense_categories (id);
alter table public.expense_categories add constraint expense_categories_id_business_uq unique (id, business_id);
alter table public.expenses drop constraint expenses_category_fk;
alter table public.expenses add foreign key (category_id, business_id) references public.expense_categories (id, business_id);

-- audit_logs must outlive anything it describes: no FK to businesses.
alter table public.audit_logs drop constraint audit_logs_business_id_fkey;

-- Tax-rate configuration must be well-formed (rates themselves are owner-configured).
create function public.valid_tax_rates(j jsonb) returns boolean language plpgsql immutable as $$
declare e jsonb; begin
  if jsonb_typeof(j) <> 'array' then return false; end if;
  for e in select * from jsonb_array_elements(j) loop
    if jsonb_typeof(e) <> 'object' or coalesce(e->>'key','') = '' or coalesce(e->>'name','') = ''
       or jsonb_typeof(e->'rate') <> 'number' or (e->>'rate')::numeric < 0 or (e->>'rate')::numeric > 100 then
      return false; end if;
  end loop; return true; end $$;
alter table public.business_settings add constraint tax_rates_valid check (public.valid_tax_rates(tax_rates));

-- ───────── Triggers ─────────
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''))
  on conflict do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Stock ledger: the only way inventory changes. Serialises per row, blocks negative stock unless allowed.
create function public.apply_stock_movement() returns trigger language plpgsql security definer set search_path = public as $$
declare cur numeric; neg_ok boolean; newq numeric; begin
  insert into public.inventory (business_id, branch_id, variant_id, quantity)
  values (new.business_id, new.branch_id, new.variant_id, 0) on conflict (branch_id, variant_id) do nothing;
  select quantity into cur from public.inventory where branch_id = new.branch_id and variant_id = new.variant_id for update;
  newq := cur + new.quantity_delta;
  select allow_negative_stock into neg_ok from public.business_settings where business_id = new.business_id;
  if new.quantity_delta < 0 and newq < 0 and not (coalesce(neg_ok,false) or new.allow_negative) then
    raise exception 'Insufficient stock: % available, % requested', cur, -new.quantity_delta using errcode = 'P0001';
  end if;
  update public.inventory set quantity = newq, updated_at = now() where branch_id = new.branch_id and variant_id = new.variant_id;
  new.quantity_after := newq; return new; end $$;
create trigger apply_stock before insert on public.stock_movements for each row execute function public.apply_stock_movement();

create function public.block_ledger_mutation() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;
create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function public.block_ledger_mutation();
create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function public.block_ledger_mutation();

create function public.audit_change() returns trigger language plpgsql security definer set search_path = public as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
        r jsonb := coalesce(n, o); begin
  insert into public.audit_logs (business_id, actor_id, action, entity_type, entity_id, old_data, new_data)
  values (coalesce((r->>'business_id')::uuid, case when tg_table_name = 'businesses' then (r->>'id')::uuid end),
          auth.uid(), lower(tg_op), tg_table_name, coalesce(r->>'id', r->>'business_id'), o, n);
  return coalesce(new, old); end $$;
do $$ declare t text; begin
  foreach t in array array['businesses','branches','terminals','business_memberships','business_settings','roles',
    'products','product_variants','customers','suppliers','expenses','vouchers','promotions','purchases'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.audit_change()', t);
  end loop; end $$;

-- Membership guard: roles must belong to this business (or be system roles); only owners manage owners; keep one owner.
create function public.guard_membership() returns trigger language plpgsql security definer set search_path = public as $$
declare rk text; rb uuid; owners int; target_biz uuid := coalesce(new.business_id, old.business_id); begin
  if auth.uid() is null then return coalesce(new, old); end if;  -- service/migration context
  if tg_op <> 'DELETE' then
    select key, business_id into rk, rb from public.roles where id = new.role_id;
    if rb is not null and rb <> new.business_id then raise exception 'Role belongs to another business' using errcode='42501'; end if;
    if rk = 'owner' and not public.is_business_owner(new.business_id)
       and exists (select 1 from public.business_memberships where business_id = new.business_id) then
      raise exception 'Only an owner can assign the owner role' using errcode='42501'; end if;
  end if;
  if tg_op in ('UPDATE','DELETE') and exists (select 1 from public.roles where id = old.role_id and key = 'owner')
     and old.status = 'active' and (tg_op = 'DELETE' or new.role_id <> old.role_id or new.status <> 'active') then
    select count(*) into owners from public.business_memberships m join public.roles r on r.id = m.role_id
      where m.business_id = old.business_id and r.key = 'owner' and m.status = 'active' and m.id <> old.id;
    if owners = 0 and exists (select 1 from public.businesses where id = old.business_id) then
      raise exception 'A business must keep at least one active owner' using errcode='P0001'; end if;
    if not public.is_business_owner(old.business_id) then
      raise exception 'Only an owner can change an owner' using errcode='42501'; end if;
  end if;
  return coalesce(new, old); end $$;
create trigger guard_membership before insert or update or delete on public.business_memberships
  for each row execute function public.guard_membership();

create function public.stamp_expense_approval() returns trigger language plpgsql as $$
begin
  if new.status = 'approved' and old.status <> 'approved' then new.approved_by := auth.uid(); new.approved_at := now(); end if;
  return new; end $$;
create trigger stamp_approval before update on public.expenses for each row execute function public.stamp_expense_approval();

-- ───────── Row Level Security ─────────
do $$ declare t text; begin
  foreach t in array array['businesses','branches','terminals','users','platform_admins','permissions','roles','role_permissions',
    'business_memberships','business_settings','product_categories','products','product_variants','inventory','stock_movements',
    'stock_transfers','stocktakes','customers','suppliers','purchases','purchase_items','shifts','cash_movements','sales',
    'sale_items','payments','refunds','loyalty_transactions','vouchers','promotions','expense_categories','expenses',
    'audit_logs','synchronization_records','receipt_counters'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop; end $$;

-- Read access for any active member of the business.
do $$ declare t text; begin
  foreach t in array array['branches','terminals','business_settings','business_memberships','product_categories','products',
    'product_variants','inventory','stock_movements','stock_transfers','stocktakes','customers','suppliers','purchases',
    'purchase_items','shifts','cash_movements','sales','sale_items','payments','refunds','loyalty_transactions','vouchers',
    'promotions','expense_categories','expenses','synchronization_records'] loop
    execute format('create policy member_read on public.%I for select to authenticated using (business_id in (select public.user_business_ids()))', t);
  end loop; end $$;

-- Write access by permission (single ALL policy per table).
do $$ declare r record; begin
  for r in select * from (values
    ('branches','settings.manage'),('terminals','settings.manage'),('business_settings','settings.manage'),
    ('promotions','settings.manage'),('product_categories','products.manage'),('products','products.manage'),
    ('product_variants','products.manage'),('customers','customers.manage'),('suppliers','suppliers.manage'),
    ('purchases','purchases.manage'),('purchase_items','purchases.manage'),('stock_transfers','inventory.adjust'),
    ('stocktakes','inventory.adjust'),('vouchers','vouchers.manage'),('expense_categories','expenses.approve'),
    ('business_memberships','staff.manage')) as x(tbl, perm) loop
    execute format('create policy perm_write on public.%I for all to authenticated using (public.has_permission(business_id, %L)) with check (public.has_permission(business_id, %L))', r.tbl, r.perm, r.perm);
  end loop; end $$;
-- business_settings rows are created by register_business only.
drop policy perm_write on public.business_settings;
create policy settings_update on public.business_settings for update to authenticated
  using (public.has_permission(business_id,'settings.manage')) with check (public.has_permission(business_id,'settings.manage'));

create policy member_read on public.businesses for select to authenticated using (id in (select public.user_business_ids()) or public.is_platform_admin());
create policy owner_update on public.businesses for update to authenticated
  using (public.has_permission(id,'settings.manage')) with check (public.has_permission(id,'settings.manage'));

create policy read_all on public.permissions for select to authenticated using (true);
create policy read_roles on public.roles for select to authenticated using (business_id is null or business_id in (select public.user_business_ids()));
create policy write_roles on public.roles for all to authenticated
  using (business_id is not null and not is_system and public.has_permission(business_id,'staff.manage'))
  with check (business_id is not null and not is_system and public.has_permission(business_id,'staff.manage'));
create policy read_role_perms on public.role_permissions for select to authenticated using (
  exists (select 1 from public.roles r where r.id = role_id and (r.business_id is null or r.business_id in (select public.user_business_ids()))));
create policy write_role_perms on public.role_permissions for all to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and r.business_id is not null and not r.is_system and public.has_permission(r.business_id,'staff.manage')))
  with check (exists (select 1 from public.roles r where r.id = role_id and r.business_id is not null and not r.is_system and public.has_permission(r.business_id,'staff.manage')));

create policy read_users on public.users for select to authenticated using (
  id = auth.uid() or exists (select 1 from public.business_memberships a join public.business_memberships b on a.business_id = b.business_id
    where a.user_id = auth.uid() and a.status = 'active' and b.user_id = public.users.id));
create policy update_self on public.users for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy expenses_insert on public.expenses for insert to authenticated
  with check (public.has_permission(business_id,'expenses.create') and created_by = auth.uid() and status = 'pending');
create policy expenses_update on public.expenses for update to authenticated
  using (public.has_permission(business_id,'expenses.approve')) with check (public.has_permission(business_id,'expenses.approve'));
-- expenses had a generic member_read above; writes are only via the two policies here.

create policy audit_read on public.audit_logs for select to authenticated using (public.has_permission(business_id,'audit.view'));
-- platform_admins and receipt_counters: no policies = inaccessible to API roles.

-- ───────── Privileges (defence in depth beneath RLS) ─────────
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
revoke select on public.platform_admins, public.receipt_counters from authenticated;
grant insert, update, delete on public.branches, public.terminals, public.roles, public.role_permissions,
  public.business_memberships, public.product_categories, public.products, public.product_variants, public.stock_transfers,
  public.stocktakes, public.customers, public.suppliers, public.purchases, public.purchase_items, public.vouchers,
  public.promotions, public.expense_categories to authenticated;
grant update on public.businesses, public.business_settings, public.users to authenticated;
grant insert, update on public.expenses to authenticated;
-- Financial/inventory tables (sales, payments, stock_movements, inventory, shifts, ...) are SELECT-only for API roles;
-- they change only through SECURITY DEFINER functions added in later phases.
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- ───────── Business registration ─────────
create function public.register_business(
  p_name text, p_address text default null, p_phone text default null, p_email text default null,
  p_currency text default 'LSL', p_prices_include_tax boolean default true,
  p_tax_rates jsonb default '[]'::jsonb, p_default_tax_key text default null
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); biz uuid; br uuid; owner_role uuid; begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if (select count(*) from public.businesses where created_by = uid) >= 5 then
    raise exception 'Business limit reached for this account' using errcode = 'P0001'; end if;
  if p_currency not in ('LSL','ZAR') then raise exception 'Unsupported currency' using errcode = '22023'; end if;
  if not public.valid_tax_rates(p_tax_rates) then raise exception 'Invalid tax configuration' using errcode = '22023'; end if;
  if p_default_tax_key is not null and not exists (select 1 from jsonb_array_elements(p_tax_rates) e where e->>'key' = p_default_tax_key) then
    raise exception 'Default tax rate not found in tax rates' using errcode = '22023'; end if;

  insert into public.businesses (name, address, phone, email, currency, created_by)
  values (trim(p_name), nullif(trim(p_address),''), nullif(trim(p_phone),''), nullif(trim(p_email),''), p_currency, uid) returning id into biz;
  insert into public.business_settings (business_id, prices_include_tax, tax_rates, default_tax_key)
  values (biz, p_prices_include_tax, p_tax_rates, p_default_tax_key);
  insert into public.branches (business_id, name) values (biz, 'Main Branch') returning id into br;
  insert into public.terminals (business_id, branch_id, name) values (biz, br, 'Terminal 1');
  select id into owner_role from public.roles where business_id is null and key = 'owner';
  insert into public.business_memberships (business_id, user_id, role_id) values (biz, uid, owner_role);
  insert into public.product_categories (business_id, name) values (biz, 'General');
  insert into public.expense_categories (business_id, name)
    select biz, n from unnest(array['Rent','Utilities','Salaries','Transport','Supplies','Other']) n;
  return biz; end $$;
revoke all on function public.register_business(text,text,text,text,text,boolean,jsonb,text) from public, anon;
grant execute on function public.register_business(text,text,text,text,text,boolean,jsonb,text) to authenticated;

-- ───────── Logo storage (Supabase only; skipped on plain Postgres) ─────────
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('business-logos','business-logos', true, 2097152, array['image/png','image/jpeg','image/webp'])
    on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    -- path convention: <business_id>/<filename>; only users with settings.manage in that business may write.
    execute $p$create policy logos_write on storage.objects for insert to authenticated
      with check (bucket_id = 'business-logos' and public.has_permission(((storage.foldername(name))[1])::uuid, 'settings.manage'))$p$;
    execute $p$create policy logos_update on storage.objects for update to authenticated
      using (bucket_id = 'business-logos' and public.has_permission(((storage.foldername(name))[1])::uuid, 'settings.manage'))$p$;
    execute $p$create policy logos_delete on storage.objects for delete to authenticated
      using (bucket_id = 'business-logos' and public.has_permission(((storage.foldername(name))[1])::uuid, 'settings.manage'))$p$;
  end if; end $$;
