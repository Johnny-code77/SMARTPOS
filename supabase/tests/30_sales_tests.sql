-- complete_sale: server-side pricing, tax, stock, idempotency, payments, credit, offline conflicts.
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000f1','owner@s.test'), ('00000000-0000-0000-0000-0000000000f2','cashier@s.test'),
 ('00000000-0000-0000-0000-0000000000f3','owner2@s.test');
do $$
declare
  o uuid := '00000000-0000-0000-0000-0000000000f1'; ca uuid := '00000000-0000-0000-0000-0000000000f2'; o2 uuid := '00000000-0000-0000-0000-0000000000f3';
  biz uuid; biz2 uuid; br uuid; br2 uuid; term uuid; pid uuid; v1 uuid; v2 uuid; svc uuid; cust uuid; cust2 uuid; archived_v uuid; v_other uuid;
  r_cashier uuid; res jsonb; res2 jsonb; n int; q numeric; pay_cash jsonb;
  function_sql text;
begin
  perform t.as_user(o);
  biz := public.register_business('Sales Shop', null, null, null, 'LSL', true, '[{"key":"vat","name":"VAT","rate":15}]'::jsonb, 'vat');
  select id into br from public.branches where business_id = biz; select id into term from public.terminals where business_id = biz;
  select id into r_cashier from public.roles where key='cashier' and business_id is null;
  insert into public.business_memberships (business_id, user_id, role_id) values (biz, ca, r_cashier);
  pid := public.save_product(biz, null, 'Maize Meal', null, null, 'vat', true, null, '[{"name":"10kg","sku":"M10","price":11500,"cost_price":6000,"opening_qty":10}]'::jsonb, br);
  select id into v1 from public.product_variants where product_id = pid;
  pid := public.save_product(biz, null, 'Haircut', null, null, null, false, null, '[{"name":"Default","price":5000}]'::jsonb);
  select id into svc from public.product_variants where product_id = pid;
  pid := public.save_product(biz, null, 'Old item', null, null, null, true, null, '[{"name":"Default","price":100},{"name":"B","price":200}]'::jsonb);
  select id into archived_v from public.product_variants where product_id = pid and name = 'Default';
  perform public.save_product(biz, pid, 'Old item', null, null, null, true, null, jsonb_build_array(jsonb_build_object('id', archived_v, 'name','Default','price',100,'archived',true), jsonb_build_object('id',(select id from public.product_variants where product_id=pid and name='B'),'name','B','price',200)));
  insert into public.customers (business_id, name, phone, credit_limit, discount_percent) values (biz, 'Credit Cust', '5551', 20000, 0) returning id into cust;
  insert into public.customers (business_id, name, phone, discount_percent) values (biz, 'Loyal 10', '5552', 10) returning id into cust2;
  reset role;
  perform t.as_user(o2); biz2 := public.register_business('Other Sales Co'); select id into v_other from public.product_variants where false; reset role;

  -- 1. basic cash sale: server prices; tax inclusive 15% => 23000 * 15/115 = 3000
  perform t.as_user(ca);
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br, 'terminal_id', term,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 2, 'unit_price', 1)),   -- client-supplied price is ignored
    'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',25000))));
  perform t.ok((res->>'total')::bigint = 23000 and (res->>'tax_total')::bigint = 3000, 'total and VAT computed by the server (client price ignored)');
  perform t.ok((res->>'change')::bigint = 2000 and (res->>'balance_due')::bigint = 0 and (res->>'amount_paid')::bigint = 23000, 'cash change calculated');
  perform t.ok((res->>'receipt_number') ~ '^R-1-000001$', 'receipt number formatted per branch');
  perform t.ok((res->>'is_test')::boolean, 'test payment mode flags the sale as test');
  reset role;
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br) = 8, 'stock deducted automatically');
  perform t.ok((select sum(amount) from public.payments where sale_id = (res->>'sale_id')::uuid and is_test) = 23000, 'cash payment recorded at amount applied, flagged test');
  perform t.ok((select cost_price from public.sale_items where sale_id = (res->>'sale_id')::uuid) = 6000, 'cost snapshot stored on sale item');

  -- 2. idempotency
  perform t.as_user(ca);
  res2 := public.complete_sale(biz, jsonb_build_object('client_sale_id', (select client_sale_id from public.sales where id = (res->>'sale_id')::uuid), 'branch_id', br,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 2)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',25000))));
  reset role;
  perform t.ok((res2->>'duplicate')::boolean and res2->>'sale_id' = res->>'sale_id', 'retry with same client_sale_id returns the original sale');
  perform t.ok((select count(*) from public.sales where business_id = biz) = 1 and (select quantity from public.inventory where variant_id = v1 and branch_id = br) = 8, 'retry created no second sale and took no extra stock');

  -- 3. stock, validation and rollback
  perform t.as_user(ca);
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 9)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',999999))))$q$, biz, br, v1), 'online sale beyond stock rejected');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',100))))$q$, biz, br, v1), 'underpayment without a customer rejected');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 0)), 'payments', '[]'::jsonb))$q$, biz, br, v1), 'zero quantity rejected');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','card','amount',11500))))$q$, biz, br, v1), 'card payment without a reference rejected');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','card','amount',20000,'reference','AP123'))))$q$, biz, br, v1), 'non-cash overpayment rejected');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','crypto','amount',11500))))$q$, biz, br, v1), 'unknown payment method rejected');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',11500))))$q$, biz, br, archived_v), 'archived variant cannot be sold');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',11500))))$q$, biz2, br, v1), 'cannot sell in another business');
  reset role;
  perform t.ok((select count(*) from public.sales where business_id = biz) = 1 and (select quantity from public.inventory where variant_id = v1 and branch_id = br) = 8, 'every rejected sale left no trace (rolled back)');

  -- 4. permissions
  perform t.as_user(ca);
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1, 'discount', 500)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',11500))))$q$, biz, br, v1), 'cashier cannot give discounts');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'custom', jsonb_build_array(jsonb_build_object('name','Misc','unit_price',1000,'quantity',1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1000))))$q$, biz, br), 'cashier cannot add custom items');
  reset role;
  perform t.as_user(o);
  -- discount: 11500 - 1000 = 10500 charged; VAT inclusive = round(10500*15/115) = 1370
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1, 'discount', 1000)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',10500))));
  perform t.ok((res->>'total')::bigint = 10500 and (res->>'tax_total')::bigint = 1370, 'discount reduces the taxable amount; tax rounded correctly');
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br,
    'custom', jsonb_build_array(jsonb_build_object('name','Delivery','unit_price',3000,'quantity',1,'tax_key','vat')), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',3000))));
  perform t.ok((res->>'total')::bigint = 3000 and (res->>'tax_total')::bigint = 391, 'custom item with tax, no stock movement');
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1, 'discount', 99999)), 'payments', '[]'::jsonb))$q$, biz, br, v1), 'discount larger than the price rejected');

  -- 5. split payment + untracked service (no stock row) + receipt sequence
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', svc, 'quantity', 2)),
    'payments', jsonb_build_array(jsonb_build_object('method','mobile_money','amount',4000,'reference','MPESA-77X'), jsonb_build_object('method','cash','amount',10000))));
  perform t.ok((res->>'total')::bigint = 10000 and (res->>'tax_total')::bigint = 0 and (res->>'change')::bigint = 4000, 'split payment: non-cash first, cash covers the rest, change on cash only');
  perform t.ok((res->>'receipt_number') = 'R-1-000004', 'receipt numbers are sequential per branch');
  reset role;
  perform t.ok((select count(*) from public.payments where sale_id = (res->>'sale_id')::uuid) = 2 and
               (select reference from public.payments where sale_id = (res->>'sale_id')::uuid and method = 'mobile_money') = 'MPESA-77X', 'each tender stored; manual reference kept');
  perform t.ok(not exists (select 1 from public.stock_movements where variant_id = svc), 'untracked service creates no stock movements');

  -- 6. customer credit, limits, customer discount, loyalty
  perform t.as_user(ca);
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br, 'customer_id', cust,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1500))));
  perform t.ok((res->>'balance_due')::bigint = 10000 and (res->>'amount_paid')::bigint = 1500, 'partial payment leaves a balance due');
  reset role;
  perform t.ok((select balance from public.customers where id = cust) = 10000, 'customer balance increased by the unpaid amount');
  perform t.as_user(ca);
  perform t.fails(format($q$select public.complete_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L, 'customer_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', '[]'::jsonb))$q$, biz, br, cust, v1), 'credit limit enforced (10000 + 11500 > 20000)');
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br, 'customer_id', cust2,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',20000))));
  perform t.ok((res->>'total')::bigint = 10350, 'customer discount of 10% applied by the server (11500 - 1150)');
  reset role;
  update public.business_settings set loyalty_enabled = true, loyalty_points_per_currency_unit = 1 where business_id = biz;
  perform t.as_user(ca);
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br, 'customer_id', cust2,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', svc, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',5000))));
  reset role;
  perform t.ok((select loyalty_points from public.customers where id = cust2) = 45 and (select count(*) from public.loyalty_transactions where customer_id = cust2) = 1, 'loyalty points earned (M45.00 after 10% discount = 45 points)');

  -- 7. offline sale beyond stock: recorded, flagged, stock negative
  perform t.as_user(ca);
  select quantity into q from public.stock_levels where variant_id = v1 and branch_id = br;
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br, 'offline_created_at', now() - interval '1 hour',
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', q + 2)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount', 99999999))));
  perform t.ok((res->>'stock_conflict')::boolean, 'offline oversell is recorded and flagged as a stock conflict');
  reset role;
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br) = -2, 'stock goes negative only for the offline conflict');
  perform t.ok((select status from public.synchronization_records where client_id = (select client_sale_id from public.sales where id = (res->>'sale_id')::uuid)) = 'conflict', 'sync record marks the conflict for manager review');

  -- 8. tax-exclusive business
  update public.business_settings set prices_include_tax = false where business_id = biz;
  perform t.as_user(o);
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br,
    'custom', jsonb_build_array(jsonb_build_object('name','Widget','unit_price',10000,'quantity',1,'tax_key','vat')), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',11500))));
  perform t.ok((res->>'total')::bigint = 11500 and (res->>'tax_total')::bigint = 1500, 'tax-exclusive pricing adds tax on top');
  reset role;

  -- 9. live mode removes the test flag; API roles still cannot write sales directly
  update public.business_settings set payment_mode = 'live' where business_id = biz;
  perform t.as_user(o);
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br,
    'custom', jsonb_build_array(jsonb_build_object('name','Live','unit_price',100,'quantity',1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',100))));
  perform t.ok(not (res->>'is_test')::boolean, 'live mode sales are not flagged as test');
  perform t.fails(format($q$insert into public.sales (business_id,branch_id,cashier_id,client_sale_id,currency,prices_include_tax,total) values (%L,%L,%L,gen_random_uuid(),'LSL',true,1)$q$, biz, br, o), 'direct inserts into sales remain blocked');
  reset role;
  perform t.as_anon(); perform t.fails(format($q$select public.complete_sale(%L, '{}'::jsonb)$q$, biz), 'anonymous users cannot sell'); reset role;
  perform t.ok((select count(*) from public.audit_logs where entity_type = 'sales' and action = 'complete') >= 8, 'every sale is audited');
end $$;
