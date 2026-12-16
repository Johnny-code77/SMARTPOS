-- complete_sale: the ONLY way a sale is created. The server prices everything; the client sends variant ids and quantities.
-- Idempotent on (business_id, client_sale_id). One transaction: sale, items, payments, stock, loyalty, credit, shift cash, audit.
--
-- Payload (jsonb):
--   client_sale_id uuid (required), branch_id uuid (required), terminal_id?, shift_id?, customer_id?, notes?, offline_created_at?
--   lines:  [{variant_id, quantity, discount?}]                 discount = minor units off this line (needs sales.discount)
--   custom: [{name, unit_price, quantity, tax_key?}]            needs sales.custom_item
--   payments: [{method: cash|card|mobile_money|bank_transfer, amount, reference?}]
--     card / mobile_money / bank_transfer are MANUAL: the cashier attests the external payment happened and must give a reference.
--     Cash may exceed what is owed (change is returned). Anything unpaid becomes customer credit (needs a customer and credit limit).

alter table public.sales add column change_given bigint not null default 0 check (change_given >= 0);

create function public.complete_sale(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
#variable_conflict use_variable
declare
  c_id uuid; c_disc numeric := 0; c_bal bigint := 0; c_limit bigint := 0;
  uid uuid := auth.uid(); cs uuid; br uuid; term uuid; shf uuid; cust uuid; sid uuid; offline timestamptz; is_off boolean;
  s record; c record; sh record; l jsonb; pv record; pay jsonb; method text; amt bigint; ref text;
  qty numeric; unit bigint; gross bigint; ldisc bigint; cdisc bigint; charge bigint; rate numeric; tax bigint; lt bigint; taxkey text; nm text;
  sub bigint := 0; dtot bigint := 0; ttot bigint := 0; total bigint := 0;
  noncash bigint := 0; cash_t bigint := 0; cash_applied bigint := 0; change bigint := 0; due bigint := 0; remaining bigint;
  cur numeric; conflict boolean := false; num bigint; bn int; rcpt text; pts bigint; exist_row record; cnt int := 0;
begin
  if uid is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  if not public.has_permission(p_business, 'sales.create') then raise exception 'Not allowed' using errcode = '42501'; end if;
  begin
    cs := (p->>'client_sale_id')::uuid; br := (p->>'branch_id')::uuid;
    term := nullif(p->>'terminal_id','')::uuid; shf := nullif(p->>'shift_id','')::uuid; cust := nullif(p->>'customer_id','')::uuid;
    offline := nullif(p->>'offline_created_at','')::timestamptz;
  exception when others then raise exception 'Invalid sale data' using errcode = '22023'; end;
  if cs is null or br is null then raise exception 'Invalid sale data' using errcode = '22023'; end if;
  is_off := offline is not null;
  if not public.can_access_branch(p_business, br) then raise exception 'You cannot sell at this branch' using errcode = '42501'; end if;
  if term is not null and not exists (select 1 from public.terminals where id = term and business_id = p_business and branch_id = br and is_active) then
    raise exception 'Terminal not found for this branch' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p->'lines','[]')) <> 'array' or jsonb_typeof(coalesce(p->'custom','[]')) <> 'array' or jsonb_typeof(coalesce(p->'payments','[]')) <> 'array' then
    raise exception 'Invalid sale data' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]')) + jsonb_array_length(coalesce(p->'custom','[]')) not between 1 and 200 then
    raise exception 'A sale needs between 1 and 200 items' using errcode = '22023'; end if;

  -- Idempotency: a retry (e.g. after a dropped connection or offline sync) returns the original result.
  select * into exist_row from public.sales where business_id = p_business and client_sale_id = cs;
  if found then
    return jsonb_build_object('duplicate', true, 'sale_id', exist_row.id, 'receipt_number', exist_row.receipt_number, 'total', exist_row.total,
      'tax_total', exist_row.tax_total, 'amount_paid', exist_row.amount_paid, 'change', exist_row.change_given, 'balance_due', exist_row.balance_due,
      'stock_conflict', exist_row.stock_conflict, 'is_test', exist_row.is_test);
  end if;

  select * into s from public.business_settings where business_id = p_business;
  select currency into nm from public.businesses where id = p_business;
  if cust is not null then
    select * into c from public.customers where id = cust and business_id = p_business and archived_at is null for update;
    if not found then raise exception 'Customer not found' using errcode = '22023'; end if;
    c_id := c.id; c_disc := c.discount_percent; c_bal := c.balance; c_limit := c.credit_limit;
  end if;
  if shf is not null then
    select * into sh from public.shifts where id = shf and business_id = p_business;
    if not found or sh.status <> 'open' or sh.cashier_id <> uid or sh.branch_id <> br then raise exception 'Open your own shift for this branch first' using errcode = '22023'; end if;
  end if;

  -- receipt number: per-branch counter, unique per business
  insert into public.receipt_counters (business_id, branch_id, last_value) values (p_business, br, 1)
    on conflict (business_id, branch_id) do update set last_value = public.receipt_counters.last_value + 1 returning last_value into num;
  select count(*) into bn from public.branches b where b.business_id = p_business
    and (b.created_at, b.id) <= (select created_at, id from public.branches where id = br);
  rcpt := s.receipt_prefix || '-' || bn || '-' || lpad(num::text, 6, '0');

  begin
    insert into public.sales (business_id, branch_id, terminal_id, shift_id, customer_id, cashier_id, client_sale_id, receipt_number, status, currency,
      prices_include_tax, is_test, offline_created_at, completed_at, notes)
    values (p_business, br, term, shf, cust, uid, cs, rcpt, 'completed', nm, s.prices_include_tax, s.payment_mode = 'test', offline, now(), nullif(left(trim(p->>'notes'), 500), ''))
    returning id into sid;
  exception when unique_violation then
    select * into exist_row from public.sales where business_id = p_business and client_sale_id = cs;
    return jsonb_build_object('duplicate', true, 'sale_id', exist_row.id, 'receipt_number', exist_row.receipt_number, 'total', exist_row.total,
      'tax_total', exist_row.tax_total, 'amount_paid', exist_row.amount_paid, 'change', exist_row.change_given, 'balance_due', exist_row.balance_due,
      'stock_conflict', exist_row.stock_conflict, 'is_test', exist_row.is_test);
  end;

  -- ── catalogue lines: price, tax and cost always come from the database ──
  for l in select * from jsonb_array_elements(coalesce(p->'lines','[]')) loop
    cnt := cnt + 1; qty := (l->>'quantity')::numeric; ldisc := coalesce((l->>'discount')::bigint, 0);
    if qty is null or qty <= 0 or qty > 1000000 or scale(qty) > 3 then raise exception 'Invalid quantity' using errcode = '22023'; end if;
    if ldisc < 0 then raise exception 'Invalid discount' using errcode = '22023'; end if;
    if ldisc > 0 and not public.has_permission(p_business, 'sales.discount') then raise exception 'You do not have permission to give discounts' using errcode = '42501'; end if;
    select pvar.id, pvar.name vname, pvar.sku, pvar.price, pvar.cost_price, p2.name pname, p2.tax_key, p2.track_stock into pv
      from public.product_variants pvar join public.products p2 on p2.id = pvar.product_id
      where pvar.id = (l->>'variant_id')::uuid and pvar.business_id = p_business and pvar.archived_at is null and p2.archived_at is null;
    if not found then raise exception 'An item in this sale is no longer available' using errcode = '22023'; end if;
    gross := round(pv.price * qty); cdisc := case when c_id is not null then round(gross * c_disc / 100) else 0 end;
    if ldisc + cdisc > gross then raise exception 'Discount cannot exceed the item price' using errcode = '22023'; end if;
    charge := gross - ldisc - cdisc;
    rate := coalesce((select (e->>'rate')::numeric from jsonb_array_elements(s.tax_rates) e where e->>'key' = pv.tax_key), 0);
    if s.prices_include_tax then tax := round(charge * rate / (100 + rate)); lt := charge; else tax := round(charge * rate / 100); lt := charge + tax; end if;
    insert into public.sale_items (business_id, sale_id, variant_id, name_snapshot, sku_snapshot, quantity, unit_price, cost_price, discount, tax_rate, tax_amount, line_total)
      values (p_business, sid, pv.id, pv.pname || case when pv.vname <> 'Default' then ' - ' || pv.vname else '' end, pv.sku, qty, pv.price, pv.cost_price, ldisc + cdisc, rate, tax, lt);
    sub := sub + gross; dtot := dtot + ldisc + cdisc; ttot := ttot + tax; total := total + lt;
    if pv.track_stock then
      if is_off then
        select coalesce(quantity, 0) into cur from public.inventory where branch_id = br and variant_id = pv.id; cur := coalesce(cur, 0);
        if cur < qty then conflict := true; end if;
      end if;
      insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta, allow_negative, reference_type, reference_id, note, created_by)
        values (p_business, br, pv.id, 'sale', -qty, is_off, 'sale', sid, rcpt, uid);
    end if;
  end loop;

  -- ── custom items (no stock) ──
  for l in select * from jsonb_array_elements(coalesce(p->'custom','[]')) loop
    cnt := cnt + 1;
    if not public.has_permission(p_business, 'sales.custom_item') then raise exception 'You do not have permission to add custom items' using errcode = '42501'; end if;
    qty := (l->>'quantity')::numeric; unit := (l->>'unit_price')::bigint; nm := left(trim(l->>'name'), 120); taxkey := nullif(l->>'tax_key', '');
    if qty is null or qty <= 0 or qty > 1000000 or scale(qty) > 3 or unit is null or unit < 0 or coalesce(nm, '') = '' then raise exception 'Invalid custom item' using errcode = '22023'; end if;
    rate := coalesce((select (e->>'rate')::numeric from jsonb_array_elements(s.tax_rates) e where e->>'key' = taxkey), 0);
    gross := round(unit * qty); charge := gross;
    if s.prices_include_tax then tax := round(charge * rate / (100 + rate)); lt := charge; else tax := round(charge * rate / 100); lt := charge + tax; end if;
    insert into public.sale_items (business_id, sale_id, variant_id, name_snapshot, quantity, unit_price, cost_price, discount, tax_rate, tax_amount, line_total, is_custom)
      values (p_business, sid, null, nm, qty, unit, 0, 0, rate, tax, lt, true);
    sub := sub + gross; ttot := ttot + tax; total := total + lt;
  end loop;

  -- ── payments ──
  for pay in select * from jsonb_array_elements(coalesce(p->'payments','[]')) loop
    method := pay->>'method'; amt := (pay->>'amount')::bigint; ref := nullif(left(trim(pay->>'reference'), 100), '');
    if method not in ('cash','card','mobile_money','bank_transfer') then raise exception 'Unsupported payment method' using errcode = '22023'; end if;
    if amt is null or amt <= 0 then raise exception 'Payment amounts must be above zero' using errcode = '22023'; end if;
    if method = 'cash' then cash_t := cash_t + amt;
    else
      if ref is null or length(ref) < 3 then raise exception 'Enter the payment reference for % payments', replace(method, '_', ' ') using errcode = '22023'; end if;
      noncash := noncash + amt;
      insert into public.payments (business_id, sale_id, method, provider, status, amount, reference, is_test, created_by, confirmed_at)
        values (p_business, sid, method, 'manual', 'confirmed', amt, ref, s.payment_mode = 'test', uid, now());
    end if;
  end loop;
  if noncash > total then raise exception 'Card, mobile money and bank payments cannot be more than the total' using errcode = '22023'; end if;
  remaining := total - noncash; cash_applied := least(cash_t, remaining); change := cash_t - cash_applied; due := total - noncash - cash_applied;
  if cash_applied > 0 then
    insert into public.payments (business_id, sale_id, method, provider, status, amount, is_test, created_by, confirmed_at)
      values (p_business, sid, 'cash', 'manual', 'confirmed', cash_applied, s.payment_mode = 'test', uid, now());
  end if;
  if due > 0 then
    if c_id is null then raise exception 'Payment is less than the total. Add a customer to sell on credit.' using errcode = '22023'; end if;
    if c_bal + due > c_limit then raise exception 'This sale would exceed the customer''s credit limit' using errcode = '22023'; end if;
    update public.customers set balance = balance + due where id = c_id;
  end if;

  -- ── loyalty, shift cash, totals, sync record, audit ──
  if s.loyalty_enabled and c_id is not null then
    pts := floor(total * s.loyalty_points_per_currency_unit / 100)::bigint;
    if pts > 0 then
      insert into public.loyalty_transactions (business_id, customer_id, sale_id, points, kind, note) values (p_business, c_id, sid, pts, 'earn', rcpt);
      update public.customers set loyalty_points = loyalty_points + pts where id = c_id;
    end if;
  end if;
  if shf is not null and cash_applied > 0 then
    insert into public.cash_movements (business_id, shift_id, kind, amount, reason, created_by) values (p_business, shf, 'sale', cash_applied, rcpt, uid);
  end if;
  update public.sales set subtotal = sub, discount_total = dtot, tax_total = ttot, total = total, amount_paid = noncash + cash_applied,
    balance_due = due, change_given = change, stock_conflict = conflict where id = sid;
  insert into public.synchronization_records (business_id, terminal_id, client_id, entity_type, status, detail)
    values (p_business, term, cs, 'sale', case when conflict then 'conflict' else 'applied' end, jsonb_build_object('sale_id', sid, 'offline', is_off))
    on conflict do nothing;
  insert into public.audit_logs (business_id, actor_id, action, entity_type, entity_id, new_data)
    values (p_business, uid, 'complete', 'sales', sid::text, jsonb_build_object('receipt', rcpt, 'total', total, 'items', cnt, 'offline', is_off, 'stock_conflict', conflict));
  return jsonb_build_object('duplicate', false, 'sale_id', sid, 'receipt_number', rcpt, 'total', total, 'tax_total', ttot, 'amount_paid', noncash + cash_applied,
    'change', change, 'balance_due', due, 'stock_conflict', conflict, 'is_test', s.payment_mode = 'test');
end $$;
revoke all on function public.complete_sale(uuid, jsonb) from public, anon;
grant execute on function public.complete_sale(uuid, jsonb) to authenticated;
