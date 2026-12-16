-- Offline sync: backdating, price-mismatch flagging, idempotency across the online/offline boundary, multi-device stock, conflict review.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1','o@off.test'), ('00000000-0000-0000-0000-0000000000a2','c@off.test');
do $$
declare
  o uuid := '00000000-0000-0000-0000-0000000000a1'; ca uuid := '00000000-0000-0000-0000-0000000000a2';
  biz uuid; br uuid; pid uuid; v1 uuid; r_cashier uuid; res jsonb; res2 jsonb; cs uuid := gen_random_uuid(); cs2 uuid := gen_random_uuid(); hour_ago timestamptz := now() - interval '3 hours';
  rec uuid; sale_json jsonb;
begin
  perform t.as_user(o);
  biz := public.register_business('Offline Shop', null, null, null, 'LSL', true, '[{"key":"vat","name":"VAT","rate":15}]'::jsonb, 'vat');
  select id into br from public.branches where business_id = biz; select id into r_cashier from public.roles where key = 'cashier' and business_id is null;
  insert into public.business_memberships (business_id, user_id, role_id) values (biz, ca, r_cashier);
  pid := public.save_product(biz, null, 'Bread', null, null, 'vat', true, null, '[{"name":"Default","price":1500,"cost_price":900,"opening_qty":3}]'::jsonb, br);
  select id into v1 from public.product_variants where product_id = pid; reset role;

  -- 1-3. clean sync, backdating, retry
  perform t.as_user(ca);
  sale_json := jsonb_build_object('client_sale_id', cs, 'branch_id', br, 'offline_created_at', hour_ago, 'expected_total', 3000,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 2)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',3000)));
  res := public.sync_offline_sale(biz, sale_json);
  perform t.ok((res->>'total')::bigint = 3000 and not coalesce((res->>'price_mismatch')::boolean, false) and not (res->>'stock_conflict')::boolean, 'offline sale syncs cleanly when prices and stock match');
  reset role;
  perform t.ok((select completed_at from public.sales where id = (res->>'sale_id')::uuid) = hour_ago, 'sale is dated when it was made offline, not when it synced');
  perform t.ok((select offline_created_at from public.sales where id = (res->>'sale_id')::uuid) = hour_ago, 'original offline time kept');
  perform t.as_user(ca);
  res2 := public.sync_offline_sale(biz, sale_json);
  perform t.ok((res2->>'duplicate')::boolean and res2->>'sale_id' = res->>'sale_id', 'repeated sync returns the same sale');
  reset role;
  perform t.ok((select count(*) from public.sales where business_id = biz) = 1 and (select quantity from public.inventory where variant_id = v1) = 1, 'repeated sync took no extra stock and made no second sale');

  -- 4. attempted online first, retried through the offline path: still one sale
  perform t.as_user(ca);
  res := public.complete_sale(biz, jsonb_build_object('client_sale_id', cs2, 'branch_id', br,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1500))));
  res2 := public.sync_offline_sale(biz, jsonb_build_object('client_sale_id', cs2, 'branch_id', br, 'offline_created_at', now(), 'expected_total', 1500,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1500))));
  reset role;
  perform t.ok((res2->>'duplicate')::boolean and (select quantity from public.inventory where variant_id = v1) = 0, 'online attempt retried as offline is recognised as the same sale');
  perform t.ok((select count(*) from public.sales where client_sale_id = cs2) = 1, 'only one sale exists for that id');

  -- 5. two devices sell the last unit: the second is recorded and flagged (stock is 0 now)
  perform t.as_user(ca);
  res := public.sync_offline_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br, 'offline_created_at', hour_ago, 'expected_total', 1500,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1500))));
  perform t.ok((res->>'stock_conflict')::boolean and (res->>'total')::bigint = 1500, 'offline sale beyond server stock is recorded and flagged, never dropped');
  reset role;
  perform t.ok((select quantity from public.inventory where variant_id = v1) = -1, 'stock shows the shortfall as negative for reconciliation');
  select id into rec from public.synchronization_records where client_id = (select client_sale_id from public.sales where id = (res->>'sale_id')::uuid);
  perform t.ok((select status from public.synchronization_records where id = rec) = 'conflict', 'conflict recorded for manager review');

  -- 6. price changed while the device was offline: server price recorded, difference flagged
  perform t.as_user(o);
  perform public.save_product(biz, pid, 'Bread', null, null, 'vat', true, null, jsonb_build_array(jsonb_build_object('id', v1, 'name','Default','price',1600)));
  perform public.adjust_stock(biz, br, v1, 10, 'Restock');
  reset role;
  perform t.as_user(ca);
  res := public.sync_offline_sale(biz, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', br, 'offline_created_at', hour_ago, 'expected_total', 1500,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',1600))));
  perform t.ok((res->>'total')::bigint = 1600 and (res->>'price_mismatch')::boolean and (res->>'expected_total')::bigint = 1500, 'server price is recorded and the mismatch is reported');
  reset role;
  perform t.ok((select detail->>'recorded_total' from public.synchronization_records where client_id = (select client_sale_id from public.sales where id = (res->>'sale_id')::uuid)) = '1600', 'mismatch details stored for review');

  -- 7. time window
  perform t.as_user(ca);
  perform t.fails(format($q$select public.sync_offline_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L, 'offline_created_at', now() + interval '2 hours',
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',9999))))$q$, biz, br, v1), 'future-dated offline sale rejected');
  perform t.fails(format($q$select public.sync_offline_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L, 'offline_created_at', now() - interval '60 days',
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',9999))))$q$, biz, br, v1), 'sale older than 45 days rejected');
  perform t.fails(format($q$select public.sync_offline_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L,
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',9999))))$q$, biz, br, v1), 'offline sale without a time rejected');
  perform t.fails(format($q$select public.sync_offline_sale(%L, jsonb_build_object('client_sale_id', gen_random_uuid(), 'branch_id', %L, 'offline_created_at', now(),
    'lines', jsonb_build_array(jsonb_build_object('variant_id', %L, 'quantity', 1, 'discount', 100)), 'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',9999))))$q$, biz, br, v1), 'offline sales still obey discount permissions');

  -- 8. conflict review
  perform t.fails(format($q$select public.review_sync_record(%L, %L)$q$, biz, rec), 'cashier cannot review conflicts');
  reset role;
  perform t.as_user(o);
  perform public.review_sync_record(biz, rec);
  perform t.ok((select reviewed_at is not null and reviewed_by = o from public.synchronization_records where id = rec), 'owner can mark a conflict as reviewed');
  perform t.fails(format($q$select public.review_sync_record(%L, %L)$q$, biz, rec), 'a conflict cannot be reviewed twice');
  perform t.ok((select count(*) from public.audit_logs where entity_type = 'synchronization_records' and action = 'review') = 1, 'review is audited');
  reset role;
  perform t.as_anon(); perform t.fails(format($q$select public.sync_offline_sale(%L, '{}'::jsonb)$q$, biz), 'anonymous users cannot sync sales'); reset role;
end $$;
