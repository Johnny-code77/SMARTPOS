-- Phase 2: products, stock operations, cost privacy, dashboard arithmetic. Reuses helpers from 10_rls_tests.sql (schema t).
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000e1','owner@c.test'), ('00000000-0000-0000-0000-0000000000e2','cashier@c.test'),
 ('00000000-0000-0000-0000-0000000000e3','invmgr@c.test'), ('00000000-0000-0000-0000-0000000000e4','branchmgr@c.test');

do $$
declare
  o uuid := '00000000-0000-0000-0000-0000000000e1'; ca uuid := '00000000-0000-0000-0000-0000000000e2';
  im uuid := '00000000-0000-0000-0000-0000000000e3'; bm uuid := '00000000-0000-0000-0000-0000000000e4';
  biz uuid; br1 uuid; br2 uuid; pid uuid; v1 uuid; v2 uuid; other_cat uuid; sale1 uuid; sale2 uuid; res jsonb; cnt int;
  r_cashier uuid; r_inv uuid; r_mgr uuid; biz_other uuid; q numeric;
begin
  perform t.as_user(o);
  biz := public.register_business('Phase2 Shop', null, null, null, 'LSL', true, '[{"key":"vat","name":"VAT","rate":15}]'::jsonb, 'vat');
  select id into br1 from public.branches where business_id = biz;
  insert into public.branches (business_id, name) values (biz, 'Second Branch') returning id into br2;
  select id into r_cashier from public.roles where key='cashier' and business_id is null;
  select id into r_inv from public.roles where key='inventory_manager' and business_id is null;
  select id into r_mgr from public.roles where key='manager' and business_id is null;
  insert into public.business_memberships (business_id, user_id, role_id) values (biz, ca, r_cashier), (biz, im, r_inv);
  insert into public.business_memberships (business_id, user_id, role_id, branch_id) values (biz, bm, r_mgr, br1);
  reset role;
  perform t.as_user('00000000-0000-0000-0000-00000000000b');  -- bob (from 10_rls_tests): a different tenant
  biz_other := public.register_business('Other Co');
  select id into other_cat from public.product_categories where business_id = biz_other limit 1;
  reset role;

  -- ── products ──
  perform t.as_user(o);
  pid := public.save_product(biz, null, '  Maize Meal 10kg ', null, 'Staple', 'vat', true, null,
    jsonb_build_array(jsonb_build_object('name','10kg','sku','MM-10','barcode','600111','cost_price',9000,'price',12000,'opening_qty',20),
                      jsonb_build_object('name','5kg','sku','MM-5','price',6500,'cost_price',4800,'opening_qty',0)), br1);
  perform t.ok((select name from public.products where id = pid) = 'Maize Meal 10kg', 'save_product creates product with trimmed name');
  select id into v1 from public.product_variants where product_id = pid and sku = 'MM-10';
  select id into v2 from public.product_variants where product_id = pid and sku = 'MM-5';
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br1) = 20, 'opening stock recorded through the ledger');
  perform t.ok((select count(*) from public.stock_movements where variant_id = v1 and movement_type = 'opening') = 1, 'opening movement logged');
  perform t.fails(format($q$select public.save_product(%L,null,'Bad',null,null,'nope',true,null,'[{"price":100}]'::jsonb)$q$, biz), 'unknown tax key rejected');
  perform t.fails(format($q$select public.save_product(%L,null,'Bad',null,null,null,true,null,'[{"price":-1}]'::jsonb)$q$, biz), 'negative price rejected');
  perform t.fails(format($q$select public.save_product(%L,null,'Bad',null,null,null,true,null,'[{"price":10.5}]'::jsonb)$q$, biz), 'fractional minor units rejected');
  perform t.fails(format($q$select public.save_product(%L,null,'Bad',%L,null,null,true,null,'[{"price":100}]'::jsonb)$q$, biz, other_cat), 'category from another business rejected');
  perform t.fails(format($q$select public.save_product(%L,null,'Dup',null,null,null,true,null,'[{"price":100,"barcode":"600111"}]'::jsonb)$q$, biz), 'duplicate barcode rejected');
  perform t.fails(format($q$select public.save_product(%L,null,'Bad',null,null,null,true,%L,'[{"price":100}]'::jsonb)$q$, biz, biz_other || '/x.png'), 'image path must be inside own business folder');
  perform t.fails(format($q$select public.save_product(%L,null,'Bad',null,null,null,false,null,'[{"price":100,"opening_qty":5}]'::jsonb,%L)$q$, biz, br1), 'untracked product cannot have stock');
  perform t.ok((select count(*) from public.products where business_id = biz) = 1, 'failed saves leave no partial products');

  -- update: price change keeps cost when key absent; atomic rollback when invalid
  perform public.save_product(biz, pid, 'Maize Meal 10kg', null, 'Staple', 'vat', true, null,
    jsonb_build_array(jsonb_build_object('id', v1, 'name','10kg','sku','MM-10','barcode','600111','price',12500),
                      jsonb_build_object('id', v2, 'name','5kg','sku','MM-5','price',6500,'cost_price',4800)));
  perform t.ok((select price from public.product_variants where id = v1) = 12500, 'variant price updated');
  perform t.ok((select cost_price from public.variant_costs(biz, pid) where variant_id = v1) = 9000, 'cost unchanged when not supplied');
  perform t.fails(format($q$select public.save_product(%L,%L,'Renamed',null,null,'vat',true,null,jsonb_build_array(
     jsonb_build_object('id',%L,'price',1,'archived',true), jsonb_build_object('id',%L,'price',1,'archived',true)))$q$, biz, pid, v1, v2), 'cannot archive every variant');
  perform t.ok((select name from public.products where id = pid) = 'Maize Meal 10kg', 'rejected update rolled back completely');
  reset role;

  -- ── cost privacy ──
  perform t.as_user(ca);
  perform t.ok(t.count(format('select price from public.product_variants where business_id = %L', biz)) = 2, 'cashier can read prices');
  perform t.fails(format($q$select cost_price from public.product_variants where business_id = %L$q$, biz), 'cashier cannot read cost_price column');
  perform t.fails(format($q$select * from public.product_variants where business_id = %L$q$, biz), 'select * on variants is denied (explicit columns required)');
  perform t.ok(t.count(format('select * from public.variant_costs(%L)', biz)) = 0, 'variant_costs returns nothing to cashier');
  perform t.fails(format($q$select cost_price from public.sale_items where business_id = %L$q$, biz), 'cashier cannot read sale_items.cost_price');
  perform t.fails(format($q$select public.save_product(%L,null,'X',null,null,null,true,null,'[{"price":1}]'::jsonb)$q$, biz), 'cashier cannot save products');
  perform t.fails(format($q$select public.adjust_stock(%L,%L,%L,5,'found stock')$q$, biz, br1, v1), 'cashier cannot adjust stock');
  reset role;
  perform t.as_user(im);
  perform t.ok((select cost_price from public.variant_costs(biz, pid) where variant_id = v1) = 9000, 'inventory manager can see cost');
  perform t.fails(format($q$select public.inventory_valuation(%L)$q$, biz), 'valuation requires finance.view');
  reset role;

  -- ── stock operations ──
  perform t.as_user(o);
  perform t.ok(public.adjust_stock(biz, br1, v1, 5, 'Received extra') = 25, 'adjust_stock adds and returns new quantity');
  perform t.fails(format($q$select public.adjust_stock(%L,%L,%L,-100,'Damaged')$q$, biz, br1, v1), 'cannot adjust below zero');
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br1) = 25, 'failed adjustment leaves stock unchanged');
  perform t.fails(format($q$select public.adjust_stock(%L,%L,%L,1,'')$q$, biz, br1, v1), 'reason required');
  perform t.fails(format($q$select public.adjust_stock(%L,%L,%L,0,'nothing')$q$, biz, br1, v1), 'zero adjustment rejected');
  perform t.fails(format($q$select public.adjust_stock(%L,%L,%L,1,'cross tenant')$q$, biz_other, br1, v1), 'cannot adjust another business');
  perform public.adjust_stock(biz, br1, v1, 0.5, 'Weighed portion');
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br1) = 25.5, 'fractional quantities supported');
  perform public.adjust_stock(biz, br1, v1, -0.5, 'Weighed portion removed');

  perform public.transfer_stock(biz, br1, br2, v1, 10, 'Restock second branch');
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br1) = 15
           and (select quantity from public.inventory where variant_id = v1 and branch_id = br2) = 10, 'transfer moves stock between branches');
  perform t.fails(format($q$select public.transfer_stock(%L,%L,%L,%L,999)$q$, biz, br1, br2, v1), 'transfer beyond available stock rejected');
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br2) = 10, 'failed transfer changes nothing');
  perform t.fails(format($q$select public.transfer_stock(%L,%L,%L,%L,1)$q$, biz, br1, br1, v1), 'transfer to same branch rejected');
  reset role;

  perform t.as_user(bm);  -- manager restricted to branch 1
  perform public.adjust_stock(biz, br1, v1, 1, 'Counted one more');
  perform t.fails(format($q$select public.adjust_stock(%L,%L,%L,1,'Wrong branch')$q$, biz, br2, v1), 'branch-restricted user cannot adjust another branch');
  perform t.fails(format($q$select public.transfer_stock(%L,%L,%L,%L,1)$q$, biz, br2, br1, v1), 'branch-restricted user cannot move stock out of another branch');
  reset role;

  perform t.as_user(o);
  res := public.apply_stocktake(biz, br1, jsonb_build_array(jsonb_build_object('variant_id', v1, 'counted', 12), jsonb_build_object('variant_id', v2, 'counted', 0)), 'Monthly count');
  perform t.ok((res->>'changed')::int = 1, 'stocktake only records items that differ');
  perform t.ok((select quantity from public.inventory where variant_id = v1 and branch_id = br1) = 12, 'stocktake sets the counted quantity');
  perform t.ok((select count(*) from public.stocktakes where business_id = biz and status = 'completed') = 1, 'stocktake session stored');
  perform t.fails(format($q$select public.apply_stocktake(%L,%L,'[{"variant_id":"%s","counted":-1}]'::jsonb)$q$, biz, br1, v1), 'negative count rejected');

  -- ── stock levels view ──
  perform public.set_reorder_level(biz, br1, v1, 15);
  perform t.ok((select status from public.stock_levels where variant_id = v1 and branch_id = br1) = 'low', 'qty 12 <= reorder 15 is low');
  perform t.ok((select status from public.stock_levels where variant_id = v2 and branch_id = br1) = 'out', 'zero stock is out');
  perform public.set_reorder_level(biz, br1, v1, 5);
  perform t.ok((select status from public.stock_levels where variant_id = v1 and branch_id = br1) = 'ok', 'qty above reorder level is ok');
  perform t.ok(t.count(format('select 1 from public.stock_levels where business_id = %L', biz)) = 4, 'one level row per active variant per branch');
  reset role;
  perform t.as_user(ca);
  perform t.ok(t.count(format('select 1 from public.stock_levels where business_id = %L', biz_other)) = 0, 'stock_levels respects tenant isolation');
  reset role;

  -- ── tax configuration protection ──
  perform t.as_user(o);
  perform t.fails(format($q$update public.business_settings set tax_rates = '[]'::jsonb, default_tax_key = null where business_id = %L$q$, biz), 'cannot remove a tax rate used by products');
  reset role;

  -- ── dashboard arithmetic (synthetic rows inserted as the database owner) ──
  insert into public.sales (id, business_id, branch_id, cashier_id, client_sale_id, receipt_number, status, currency, prices_include_tax, total, tax_total, discount_total, completed_at)
    values (gen_random_uuid(), biz, br1, o, gen_random_uuid(), 'R-1', 'completed', 'LSL', true, 23000, 3000, 500, now()) returning id into sale1;
  insert into public.sales (id, business_id, branch_id, cashier_id, client_sale_id, receipt_number, status, currency, prices_include_tax, total, tax_total, completed_at, is_test)
    values (gen_random_uuid(), biz, br1, o, gen_random_uuid(), 'R-2', 'completed', 'LSL', true, 99999, 0, now(), true) returning id into sale2;
  insert into public.sale_items (business_id, sale_id, variant_id, name_snapshot, quantity, unit_price, cost_price, tax_rate, tax_amount, line_total)
    values (biz, sale1, v1, 'Maize Meal 10kg', 1, 12500, 9000, 15, 1630, 12500), (biz, sale1, v2, 'Maize Meal 5kg', 2, 6500, 4800, 15, 1696, 10500);
  insert into public.payments (business_id, sale_id, method, status, amount) values (biz, sale1, 'cash', 'confirmed', 15000), (biz, sale1, 'mobile_money', 'confirmed', 8000);
  insert into public.expenses (business_id, description, amount, status, expense_date) values (biz, 'Electricity', 2000, 'approved', current_date), (biz, 'Pending thing', 9999, 'pending', current_date);

  perform t.as_user(o);
  res := public.dashboard_summary(biz, null, current_date - 6, current_date, 'day');
  perform t.ok((res->'totals'->>'sales')::bigint = 23000 and (res->'totals'->>'transactions')::int = 1, 'dashboard excludes test-mode sales by default');
  perform t.ok((res->'totals'->>'average')::bigint = 23000 and (res->'totals'->>'tax')::bigint = 3000, 'average and tax correct');
  -- net revenue = (12500-1630)+(10500-1696) = 19674; cogs = 9000 + 2*4800 = 18600; gross = 1074; net = 1074 - 2000 (approved only)
  perform t.ok((res->'totals'->>'cogs')::bigint = 18600 and (res->'totals'->>'gross_profit')::bigint = 1074, 'gross profit = net-of-tax revenue minus cost of goods');
  perform t.ok((res->'totals'->>'expenses')::bigint = 2000 and (res->'totals'->>'net_profit')::bigint = -926, 'only approved expenses reduce net profit');
  perform t.ok(jsonb_array_length(res->'series') = 7, 'series fills days with no sales');
  perform t.ok((select sum((e->>'revenue')::bigint) from jsonb_array_elements(res->'series') e) = 23000, 'series totals match');
  perform t.ok((res->'payments'->0->>'method') = 'cash' and (res->'payments'->1->>'amount')::bigint = 8000, 'payment breakdown by method');
  perform t.ok(res->'top_products'->0->>'name' = 'Maize Meal 10kg' or res->'top_products'->0->>'name' = 'Maize Meal 5kg', 'top products returned');
  perform t.ok(jsonb_array_length(res->'recent') = 1, 'recent transactions listed');
  res := public.dashboard_summary(biz, null, current_date, current_date, 'day', true);
  perform t.ok((res->'totals'->>'transactions')::int = 2, 'test-mode sales included only when requested');
  res := public.dashboard_summary(biz, br2, current_date - 6, current_date, 'week');
  perform t.ok((res->'totals'->>'transactions')::int = 0, 'branch filter applies');
  perform t.fails(format($q$select public.dashboard_summary(%L,null,current_date,current_date - 1)$q$, biz), 'inverted range rejected');
  perform t.ok((public.inventory_valuation(biz)->>'cost_value')::bigint = 12 * 9000 + 10 * 9000, 'valuation = quantity x cost across branches');
  reset role;

  perform t.as_user(im);
  res := public.dashboard_summary(biz, null, current_date, current_date);
  perform t.ok(res->'totals'->'gross_profit' = 'null'::jsonb and res->'totals'->'net_profit' = 'null'::jsonb, 'profit figures hidden without finance.view');
  reset role;
  perform t.as_user(ca);
  perform t.fails(format($q$select public.dashboard_summary(%L,null,current_date,current_date)$q$, biz), 'cashier cannot open the dashboard');
  reset role;
  perform t.as_user(o);
  perform t.fails(format($q$select public.dashboard_summary(%L,null,current_date,current_date)$q$, biz_other), 'dashboard of another business denied');
  reset role;
end $$;
