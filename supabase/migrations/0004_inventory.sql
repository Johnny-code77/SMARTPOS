-- Phase 2: product + stock operations, stock levels view, dashboard aggregation, cost-price privacy.
-- Money amounts below are integer minor units. sale_items.line_total INCLUDES tax; tax_amount is the tax part.

-- ───────── Cost privacy (column level) ─────────
-- cost_price is readable only through variant_costs() / inventory_valuation(), which check permissions.
-- NOTE: clients must list columns explicitly on these tables; select * is denied.
revoke select on public.product_variants from authenticated;
grant select (id, business_id, product_id, name, attributes, sku, barcode, price, wholesale_price, archived_at, created_at, updated_at)
  on public.product_variants to authenticated;
revoke select on public.sale_items from authenticated;
grant select (id, business_id, sale_id, variant_id, name_snapshot, sku_snapshot, quantity, unit_price, discount, tax_rate, tax_amount, line_total, is_custom)
  on public.sale_items to authenticated;

-- ───────── Helpers ─────────
create function public.can_access_branch(p_business uuid, p_branch uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.business_memberships m where m.user_id = auth.uid() and m.business_id = p_business
                   and m.status = 'active' and (m.branch_id is null or m.branch_id = p_branch))
     and exists (select 1 from public.branches b where b.id = p_branch and b.business_id = p_business and b.is_active) $$;

create function public.variant_costs(p_business uuid, p_product uuid default null)
returns table (variant_id uuid, cost_price bigint) language sql stable security definer set search_path = public, pg_temp as $$
  select v.id, v.cost_price from public.product_variants v
  where v.business_id = p_business and (p_product is null or v.product_id = p_product)
    and (public.has_permission(p_business, 'products.manage') or public.has_permission(p_business, 'finance.view')) $$;

-- Tax keys on products must exist in the business's tax configuration; a rate in use cannot be removed.
create function public.validate_product_tax() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tax_key is not null and not exists (select 1 from public.business_settings s, jsonb_array_elements(s.tax_rates) e
      where s.business_id = new.business_id and e->>'key' = new.tax_key) then
    raise exception 'Unknown tax rate "%"', new.tax_key using errcode = '22023'; end if;
  return new; end $$;
create trigger validate_tax before insert or update of tax_key on public.products for each row execute function public.validate_product_tax();

create function public.protect_tax_rates() returns trigger language plpgsql security definer set search_path = public as $$
declare k text; begin
  if new.default_tax_key is not null and not exists (select 1 from jsonb_array_elements(new.tax_rates) e where e->>'key' = new.default_tax_key) then
    raise exception 'Default tax rate must be one of the listed rates' using errcode = '22023'; end if;
  for k in select e->>'key' from jsonb_array_elements(old.tax_rates) e
           where not exists (select 1 from jsonb_array_elements(new.tax_rates) n where n->>'key' = e->>'key') loop
    if exists (select 1 from public.products where business_id = new.business_id and tax_key = k) then
      raise exception 'Tax rate "%" is used by products and cannot be removed', k using errcode = 'P0001'; end if;
  end loop; return new; end $$;
create trigger protect_tax before update of tax_rates, default_tax_key on public.business_settings for each row execute function public.protect_tax_rates();

-- ───────── Product save (create + update, atomic) ─────────
create function public.save_product(p_business uuid, p_product uuid, p_name text, p_category uuid, p_description text,
  p_tax_key text, p_track_stock boolean, p_image_path text, p_variants jsonb, p_branch uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare pid uuid; v jsonb; vid uuid; qty numeric; nm text; begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_permission(p_business, 'products.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_variants) <> 'array' or jsonb_array_length(p_variants) not between 1 and 50 then
    raise exception 'A product needs between 1 and 50 variants' using errcode = '22023'; end if;
  if p_image_path is not null and p_image_path not like p_business::text || '/%' then
    raise exception 'Invalid image path' using errcode = '22023'; end if;

  if p_product is null then
    insert into public.products (business_id, category_id, name, description, tax_key, track_stock, image_path)
    values (p_business, p_category, trim(p_name), nullif(trim(p_description), ''), p_tax_key, p_track_stock, p_image_path) returning id into pid;
  else
    update public.products set category_id = p_category, name = trim(p_name), description = nullif(trim(p_description), ''),
      tax_key = p_tax_key, track_stock = p_track_stock, image_path = p_image_path
    where id = p_product and business_id = p_business returning id into pid;
    if pid is null then raise exception 'Product not found' using errcode = 'P0002'; end if;
  end if;

  for v in select * from jsonb_array_elements(p_variants) loop
    if jsonb_typeof(v->'price') <> 'number' or (v->>'price')::numeric < 0 or (v->>'price')::numeric <> trunc((v->>'price')::numeric) then
      raise exception 'Price must be a whole number of minor units' using errcode = '22023'; end if;
    if v ? 'cost_price' and (jsonb_typeof(v->'cost_price') <> 'number' or (v->>'cost_price')::numeric < 0 or (v->>'cost_price')::numeric <> trunc((v->>'cost_price')::numeric)) then
      raise exception 'Cost price must be a whole number of minor units' using errcode = '22023'; end if;
    if jsonb_typeof(v->'wholesale_price') = 'number' and ((v->>'wholesale_price')::numeric < 0 or (v->>'wholesale_price')::numeric <> trunc((v->>'wholesale_price')::numeric)) then
      raise exception 'Wholesale price must be a whole number of minor units' using errcode = '22023'; end if;
    nm := coalesce(nullif(trim(v->>'name'), ''), 'Default');
    vid := nullif(v->>'id', '')::uuid;
    if vid is null then
      insert into public.product_variants (business_id, product_id, name, sku, barcode, cost_price, price, wholesale_price)
      values (p_business, pid, nm, nullif(trim(v->>'sku'), ''), nullif(trim(v->>'barcode'), ''),
              coalesce((v->>'cost_price')::bigint, 0), (v->>'price')::bigint,
              case when jsonb_typeof(v->'wholesale_price') = 'number' then (v->>'wholesale_price')::bigint end) returning id into vid;
      qty := coalesce((v->>'opening_qty')::numeric, 0);
      if qty < 0 then raise exception 'Opening stock cannot be negative' using errcode = '22023'; end if;
      if qty > 0 then
        if not p_track_stock then raise exception 'Cannot hold stock for an untracked product' using errcode = '22023'; end if;
        if not public.has_permission(p_business, 'inventory.adjust') then raise exception 'Not allowed to set opening stock' using errcode = '42501'; end if;
        if p_branch is null or not public.can_access_branch(p_business, p_branch) then raise exception 'Choose a branch for opening stock' using errcode = '22023'; end if;
        insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta, note, created_by)
        values (p_business, p_branch, vid, 'opening', qty, 'Opening stock', auth.uid());
      end if;
    else
      update public.product_variants set name = nm, sku = nullif(trim(v->>'sku'), ''), barcode = nullif(trim(v->>'barcode'), ''),
        price = (v->>'price')::bigint,
        wholesale_price = case when jsonb_typeof(v->'wholesale_price') = 'number' then (v->>'wholesale_price')::bigint end,
        cost_price = case when v ? 'cost_price' then (v->>'cost_price')::bigint else cost_price end,
        archived_at = case when coalesce((v->>'archived')::boolean, false) then coalesce(archived_at, now()) else null end
      where id = vid and product_id = pid and business_id = p_business;
      if not found then raise exception 'Variant not found' using errcode = 'P0002'; end if;
    end if;
  end loop;
  if not exists (select 1 from public.product_variants where product_id = pid and archived_at is null) then
    raise exception 'A product needs at least one active variant' using errcode = '22023'; end if;
  return pid; end $$;

-- ───────── Stock operations (the only write path for inventory) ─────────
create function public.adjust_stock(p_business uuid, p_branch uuid, p_variant uuid, p_delta numeric, p_note text)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare after_q numeric; begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_permission(p_business, 'inventory.adjust') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not public.can_access_branch(p_business, p_branch) then raise exception 'You cannot change stock at this branch' using errcode = '42501'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 1000000000 then raise exception 'Enter a non-zero quantity' using errcode = '22023'; end if;
  if p_note is null or length(trim(p_note)) < 3 then raise exception 'A reason is required for stock adjustments' using errcode = '22023'; end if;
  if not exists (select 1 from public.product_variants v join public.products p on p.id = v.product_id
                 where v.id = p_variant and v.business_id = p_business and p.track_stock) then
    raise exception 'This item does not track stock' using errcode = '22023'; end if;
  insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta, note, created_by)
  values (p_business, p_branch, p_variant, 'adjustment', p_delta, trim(p_note), auth.uid()) returning quantity_after into after_q;
  return after_q; end $$;

create function public.transfer_stock(p_business uuid, p_from uuid, p_to uuid, p_variant uuid, p_qty numeric, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_permission(p_business, 'inventory.adjust') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_from = p_to then raise exception 'Choose two different branches' using errcode = '22023'; end if;
  if not public.can_access_branch(p_business, p_from) then raise exception 'You cannot move stock out of this branch' using errcode = '42501'; end if;
  if not exists (select 1 from public.branches where id = p_to and business_id = p_business and is_active) then
    raise exception 'Destination branch not found' using errcode = '22023'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 1000000000 then raise exception 'Enter a quantity above zero' using errcode = '22023'; end if;
  if not exists (select 1 from public.product_variants v join public.products p on p.id = v.product_id
                 where v.id = p_variant and v.business_id = p_business and p.track_stock) then
    raise exception 'This item does not track stock' using errcode = '22023'; end if;
  insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta, note, created_by, reference_type)
  values (p_business, p_from, p_variant, 'transfer_out', -p_qty, nullif(trim(p_note), ''), auth.uid(), 'transfer');
  insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta, note, created_by, reference_type)
  values (p_business, p_to, p_variant, 'transfer_in', p_qty, nullif(trim(p_note), ''), auth.uid(), 'transfer'); end $$;

-- Stocktake: p_counts = [{"variant_id": "...", "counted": 12}]. Differences become 'stocktake' movements, atomically.
create function public.apply_stocktake(p_business uuid, p_branch uuid, p_counts jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c jsonb; vid uuid; counted numeric; cur numeric; d numeric; changed int := 0; log jsonb := '[]'::jsonb; sid uuid; begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_permission(p_business, 'inventory.adjust') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not public.can_access_branch(p_business, p_branch) then raise exception 'You cannot count stock at this branch' using errcode = '42501'; end if;
  if jsonb_typeof(p_counts) <> 'array' or jsonb_array_length(p_counts) not between 1 and 2000 then
    raise exception 'Provide between 1 and 2000 counted items' using errcode = '22023'; end if;
  for c in select * from jsonb_array_elements(p_counts) loop
    vid := (c->>'variant_id')::uuid; counted := (c->>'counted')::numeric;
    if counted is null or counted < 0 or counted > 1000000000 then raise exception 'Counted quantity must be zero or more' using errcode = '22023'; end if;
    if not exists (select 1 from public.product_variants v join public.products p on p.id = v.product_id
                   where v.id = vid and v.business_id = p_business and p.track_stock) then
      raise exception 'Item % does not track stock', vid using errcode = '22023'; end if;
    insert into public.inventory (business_id, branch_id, variant_id, quantity) values (p_business, p_branch, vid, 0)
      on conflict (branch_id, variant_id) do nothing;
    select quantity into cur from public.inventory where branch_id = p_branch and variant_id = vid for update;
    d := counted - cur;
    log := log || jsonb_build_object('variant_id', vid, 'expected', cur, 'counted', counted, 'difference', d);
    if d <> 0 then
      insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta, allow_negative, note, created_by, reference_type)
      values (p_business, p_branch, vid, 'stocktake', d, false, coalesce(nullif(trim(p_note), ''), 'Stocktake'), auth.uid(), 'stocktake');
      changed := changed + 1; end if;
  end loop;
  insert into public.stocktakes (business_id, branch_id, status, counts, created_by, completed_at)
  values (p_business, p_branch, 'completed', log, auth.uid(), now()) returning id into sid;
  return jsonb_build_object('stocktake_id', sid, 'counted', jsonb_array_length(p_counts), 'changed', changed); end $$;

create function public.set_reorder_level(p_business uuid, p_branch uuid, p_variant uuid, p_level numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_permission(p_business, 'inventory.adjust') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not public.can_access_branch(p_business, p_branch) then raise exception 'You cannot change this branch' using errcode = '42501'; end if;
  if p_level is not null and (p_level < 0 or p_level > 1000000000) then raise exception 'Reorder level must be zero or more' using errcode = '22023'; end if;
  if not exists (select 1 from public.product_variants where id = p_variant and business_id = p_business) then raise exception 'Item not found' using errcode = 'P0002'; end if;
  insert into public.inventory (business_id, branch_id, variant_id, quantity, reorder_level) values (p_business, p_branch, p_variant, 0, p_level)
  on conflict (branch_id, variant_id) do update set reorder_level = excluded.reorder_level, updated_at = now(); end $$;

-- ───────── Stock levels: one row per active variant per active branch (RLS applies via security_invoker) ─────────
create view public.stock_levels with (security_invoker = true) as
select v.business_id, b.id as branch_id, b.name as branch_name, v.id as variant_id, p.id as product_id, p.name as product_name,
       p.category_id, v.name as variant_name, v.sku, v.barcode, v.price, p.track_stock,
       coalesce(i.quantity, 0) as quantity, i.reorder_level, coalesce(i.reorder_level, s.low_stock_threshold) as effective_reorder_level,
       case when not p.track_stock then 'untracked'
            when coalesce(i.quantity, 0) <= 0 then 'out'
            when coalesce(i.quantity, 0) <= coalesce(i.reorder_level, s.low_stock_threshold) then 'low'
            else 'ok' end as status
from public.product_variants v
join public.products p on p.id = v.product_id and p.business_id = v.business_id
join public.branches b on b.business_id = v.business_id and b.is_active
join public.business_settings s on s.business_id = v.business_id
left join public.inventory i on i.variant_id = v.id and i.branch_id = b.id
where v.archived_at is null and p.archived_at is null;
grant select on public.stock_levels to authenticated;

create function public.inventory_valuation(p_business uuid, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r jsonb; begin
  if not public.has_permission(p_business, 'finance.view') then raise exception 'Not allowed' using errcode = '42501'; end if;
  select jsonb_build_object('cost_value', coalesce(sum(round(i.quantity * v.cost_price)), 0)::bigint,
         'retail_value', coalesce(sum(round(i.quantity * v.price)), 0)::bigint, 'units', coalesce(sum(i.quantity), 0), 'items', count(*))
  into r from public.inventory i join public.product_variants v on v.id = i.variant_id
  where i.business_id = p_business and i.quantity > 0 and (p_branch is null or i.branch_id = p_branch);
  return r; end $$;

-- ───────── Dashboard ─────────
create function public.dashboard_summary(p_business uuid, p_branch uuid, p_from date, p_to date,
  p_group text default 'day', p_include_test boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare tz text; cur text; fin boolean; res jsonb; begin
  if not public.has_permission(p_business, 'reports.view') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_group not in ('day','week','month') or p_to < p_from or p_to - p_from > 731 then raise exception 'Invalid date range' using errcode = '22023'; end if;
  if p_branch is not null and not exists (select 1 from public.branches where id = p_branch and business_id = p_business) then
    raise exception 'Branch not found' using errcode = 'P0002'; end if;
  select timezone, currency into tz, cur from public.businesses where id = p_business;
  fin := public.has_permission(p_business, 'finance.view');

  with s as materialized (
    select id, total, tax_total, discount_total, receipt_number, completed_at, is_test, (completed_at at time zone tz)::date as d
    from public.sales where business_id = p_business and status in ('completed','partially_refunded') and completed_at is not null
      and (p_branch is null or branch_id = p_branch) and (p_include_test or not is_test)
      and (completed_at at time zone tz)::date between p_from and p_to),
  si as materialized (select i.* from public.sale_items i join s on s.id = i.sale_id where i.business_id = p_business),
  tot as (select coalesce(sum(total),0)::bigint sales, count(*) n, coalesce(sum(tax_total),0)::bigint tax, coalesce(sum(discount_total),0)::bigint disc from s),
  prof as (select coalesce(sum(line_total - tax_amount),0)::bigint net_rev, coalesce(sum(round(cost_price * quantity)),0)::bigint cogs from si),
  ex as (select coalesce(sum(amount),0)::bigint amt from public.expenses where business_id = p_business and status = 'approved'
         and expense_date between p_from and p_to and (p_branch is null or branch_id = p_branch)),
  buckets as (select distinct date_trunc(p_group, g)::date as b from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g),
  series as (select b.b as day, coalesce(sum(s.total),0)::bigint revenue, count(s.id) transactions
             from buckets b left join s on date_trunc(p_group, s.d::timestamp)::date = b.b group by b.b order by b.b),
  pay as (select p.method, sum(p.amount)::bigint amount from public.payments p join s on s.id = p.sale_id
          where p.business_id = p_business and p.status = 'confirmed' group by p.method order by 2 desc),
  top as (select max(name_snapshot) name, sum(quantity) quantity, sum(line_total)::bigint revenue from si
          group by coalesce(variant_id::text, name_snapshot) order by sum(line_total) desc limit 5),
  low as (select product_name, variant_name, branch_name, quantity, status from public.stock_levels
          where business_id = p_business and status in ('low','out') and (p_branch is null or branch_id = p_branch)
          order by (status = 'out') desc, quantity limit 8),
  lowc as (select count(*) filter (where status = 'low') low, count(*) filter (where status = 'out')out from public.stock_levels
           where business_id = p_business and (p_branch is null or branch_id = p_branch)),
  recent as (select receipt_number, total, completed_at, is_test from s order by completed_at desc limit 8)
  select jsonb_build_object(
    'currency', cur, 'timezone', tz, 'from', p_from, 'to', p_to, 'group', p_group,
    'totals', jsonb_build_object('sales', tot.sales, 'transactions', tot.n, 'average', case when tot.n > 0 then tot.sales / tot.n else 0 end,
        'tax', tot.tax, 'discounts', tot.disc,
        'cogs', case when fin then prof.cogs end, 'gross_profit', case when fin then prof.net_rev - prof.cogs end,
        'expenses', case when fin then ex.amt end, 'net_profit', case when fin then prof.net_rev - prof.cogs - ex.amt end),
    'series', (select coalesce(jsonb_agg(to_jsonb(series)), '[]') from series),
    'payments', (select coalesce(jsonb_agg(to_jsonb(pay)), '[]') from pay),
    'top_products', (select coalesce(jsonb_agg(to_jsonb(top)), '[]') from top),
    'low_stock', (select coalesce(jsonb_agg(to_jsonb(low)), '[]') from low),
    'stock_counts', (select to_jsonb(lowc) from lowc),
    'recent', (select coalesce(jsonb_agg(to_jsonb(recent)), '[]') from recent))
  into res from tot, prof, ex;
  return res; end $$;

-- ───────── Grants ─────────
revoke all on function public.can_access_branch(uuid,uuid), public.variant_costs(uuid,uuid),
  public.save_product(uuid,uuid,text,uuid,text,text,boolean,text,jsonb,uuid), public.adjust_stock(uuid,uuid,uuid,numeric,text),
  public.transfer_stock(uuid,uuid,uuid,uuid,numeric,text), public.apply_stocktake(uuid,uuid,jsonb,text),
  public.set_reorder_level(uuid,uuid,uuid,numeric), public.inventory_valuation(uuid,uuid),
  public.dashboard_summary(uuid,uuid,date,date,text,boolean) from public, anon;
grant execute on function public.can_access_branch(uuid,uuid), public.variant_costs(uuid,uuid),
  public.save_product(uuid,uuid,text,uuid,text,text,boolean,text,jsonb,uuid), public.adjust_stock(uuid,uuid,uuid,numeric,text),
  public.transfer_stock(uuid,uuid,uuid,uuid,numeric,text), public.apply_stocktake(uuid,uuid,jsonb,text),
  public.set_reorder_level(uuid,uuid,uuid,numeric), public.inventory_valuation(uuid,uuid),
  public.dashboard_summary(uuid,uuid,date,date,text,boolean) to authenticated;

-- ───────── Product image storage (Supabase only) ─────────
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('product-images','product-images', true, 3145728, array['image/png','image/jpeg','image/webp'])
    on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute $p$create policy product_images_write on storage.objects for insert to authenticated
      with check (bucket_id = 'product-images' and public.has_permission(((storage.foldername(name))[1])::uuid, 'products.manage'))$p$;
    execute $p$create policy product_images_update on storage.objects for update to authenticated
      using (bucket_id = 'product-images' and public.has_permission(((storage.foldername(name))[1])::uuid, 'products.manage'))$p$;
    execute $p$create policy product_images_delete on storage.objects for delete to authenticated
      using (bucket_id = 'product-images' and public.has_permission(((storage.foldername(name))[1])::uuid, 'products.manage'))$p$;
  end if; end $$;
