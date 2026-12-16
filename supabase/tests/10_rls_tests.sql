-- Isolation, permission and integrity tests. Each failed assertion raises and aborts the run.
create schema t;
grant usage on schema t to authenticated, anon;
create function t.ok(cond boolean, label text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL: %', label; end if; raise notice 'pass: %', label; end $$;
create function t.fails(stmt text, label text) returns void language plpgsql as $$
declare n bigint; begin
  -- Rejected = raises an error, OR (for UPDATE/DELETE hidden by RLS) affects zero rows.
  begin execute stmt; get diagnostics n = row_count;
  exception when others then raise notice 'pass: % (%)', label, sqlerrm; return; end;
  if n = 0 then raise notice 'pass: % (0 rows affected)', label; return; end if;
  raise exception 'FAIL (statement took effect but should be rejected): %', label; end $$;
create function t.count(stmt text) returns bigint language plpgsql as $$
declare n bigint; begin execute 'select count(*) from (' || stmt || ') s' into n; return n; end $$;
create function t.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); execute 'set local role authenticated'; end $$;
create function t.as_anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub','', true); execute 'set local role anon'; end $$;
grant execute on all functions in schema t to authenticated, anon;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','alice@a.test','{"full_name":"Alice"}'),
 ('00000000-0000-0000-0000-00000000000b','bob@b.test','{"full_name":"Bob"}'),
 ('00000000-0000-0000-0000-00000000000c','carol@a.test','{"full_name":"Carol"}'),
 ('00000000-0000-0000-0000-00000000000d','dave@a.test','{}');

do $$
declare
  alice uuid := '00000000-0000-0000-0000-00000000000a'; bob uuid := '00000000-0000-0000-0000-00000000000b';
  carol uuid := '00000000-0000-0000-0000-00000000000c'; dave uuid := '00000000-0000-0000-0000-00000000000d';
  biz_a uuid; biz_b uuid; cat_b uuid; var_a uuid; prod_a uuid; br_a uuid; r_cashier uuid; r_owner uuid; r_manager uuid;
begin
  perform t.ok((select count(*) from public.users) = 4, 'profile row auto-created for each auth user');

  -- registration
  perform t.as_anon();
  perform t.fails($q$select public.register_business('X')$q$, 'anon cannot register a business');
  perform t.fails($q$select count(*) from public.businesses$q$, 'anon has no table access');
  reset role;

  perform t.as_user(alice);
  biz_a := public.register_business('Alice Shop', 'Maseru', '+26650000000', null, 'LSL', true,
            '[{"key":"vat","name":"VAT","rate":15}]'::jsonb, 'vat');
  perform t.ok(t.count('select 1 from public.branches') = 1 and t.count('select 1 from public.terminals') = 1,
               'register_business creates default branch and terminal');
  perform t.fails($q$select public.register_business('Bad', null,null,null,'USD')$q$, 'unsupported currency rejected');
  perform t.fails($q$select public.register_business('Bad', null,null,null,'LSL',true,'[{"key":"x","name":"X","rate":150}]'::jsonb)$q$, 'tax rate above 100 rejected');
  perform t.fails($q$select public.register_business('Bad', null,null,null,'LSL',true,'[]'::jsonb,'missing')$q$, 'default tax key must exist');
  perform t.fails($q$select public.register_business('   ')$q$, 'blank business name rejected');
  reset role;

  perform t.as_user(bob);
  biz_b := public.register_business('Bob Mart');
  insert into public.product_categories (business_id, name) values (biz_b, 'Drinks') returning id into cat_b;
  reset role;

  -- membership: Alice adds Carol (cashier) and Dave (manager)
  select id into r_cashier from public.roles where key='cashier' and business_id is null;
  select id into r_manager from public.roles where key='manager' and business_id is null;
  select id into r_owner from public.roles where key='owner' and business_id is null;
  perform t.as_user(alice);
  insert into public.business_memberships (business_id, user_id, role_id) values (biz_a, carol, r_cashier), (biz_a, dave, r_manager);
  perform t.fails(format($q$insert into public.business_memberships (business_id,user_id,role_id) values (%L,%L,%L)$q$, biz_b, alice, r_cashier),
                  'owner of A cannot add members to business B');
  reset role;

  -- tenant isolation on reads
  perform t.as_user(alice);
  perform t.ok(t.count('select 1 from public.businesses') = 1, 'alice sees only her business');
  perform t.ok(t.count(format('select 1 from public.product_categories where business_id = %L', biz_b)) = 0, 'alice cannot read B categories');
  perform t.ok(t.count('select 1 from public.users') = 3, 'alice sees profiles of her own team only (not bob)');
  reset role;
  perform t.as_user(bob);
  perform t.ok(t.count(format('select 1 from public.business_settings where business_id = %L', biz_a)) = 0, 'bob cannot read A settings');
  reset role;

  -- role-based write permissions
  perform t.as_user(carol);
  perform t.fails(format($q$insert into public.products (business_id,name) values (%L,'Hack')$q$, biz_a), 'cashier cannot create products');
  perform t.fails(format($q$update public.business_settings set allow_negative_stock = true where business_id=%L$q$, biz_a), 'cashier cannot change settings');
  insert into public.customers (business_id, name) values (biz_a, 'Walk-in');
  perform t.ok(true, 'cashier can register customers');
  perform t.fails(format($q$insert into public.expenses (business_id,description,amount,created_by,status) values (%L,'x',100,%L,'approved')$q$, biz_a, carol), 'cashier cannot self-approve expense on insert');
  reset role;

  perform t.as_user(dave);
  insert into public.products (business_id, name) values (biz_a, 'Bread') returning id into prod_a;
  insert into public.product_variants (business_id, product_id, price, cost_price, sku, barcode) values (biz_a, prod_a, 1500, 900, 'BRD-1', '6001') returning id into var_a;
  perform t.ok(true, 'manager can create product and variant');
  perform t.fails(format($q$insert into public.products (business_id,name,category_id) values (%L,'Leak',%L)$q$, biz_a, cat_b),
                  'cross-tenant category reference blocked by composite FK');
  perform t.fails(format($q$insert into public.product_variants (business_id,product_id,price,sku) values (%L,%L,100,'BRD-1')$q$, biz_a, prod_a), 'duplicate SKU per business rejected');
  perform t.fails(format($q$insert into public.product_variants (business_id,product_id,price) values (%L,%L,-5)$q$, biz_a, prod_a), 'negative price rejected');
  perform t.fails(format($q$update public.business_memberships set role_id=%L where user_id=%L$q$, r_owner, dave), 'manager cannot promote self to owner');
  reset role;

  -- financial tables are not writable through the API
  perform t.as_user(alice);
  select id into br_a from public.branches limit 1;
  perform t.fails(format($q$insert into public.stock_movements (business_id,branch_id,variant_id,movement_type,quantity_delta) values (%L,%L,%L,'adjustment',100)$q$, biz_a, br_a, var_a), 'API role cannot write stock ledger directly');
  perform t.fails(format($q$update public.inventory set quantity = 999 where business_id=%L$q$, biz_a), 'API role cannot edit inventory directly');
  perform t.fails(format($q$insert into public.sales (business_id,branch_id,cashier_id,client_sale_id,currency,prices_include_tax,total) values (%L,%L,%L,gen_random_uuid(),'LSL',true,1)$q$, biz_a, br_a, alice), 'API role cannot insert sales directly');
  perform t.fails(format($q$insert into public.payments (business_id,sale_id,method,amount) values (%L,gen_random_uuid(),'cash',1)$q$, biz_a), 'API role cannot insert payments directly');
  reset role;

  -- stock ledger rules (run as definer-level context, as server functions will)
  insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta) values (biz_a, br_a, var_a, 'opening', 10);
  perform t.ok((select quantity from public.inventory where variant_id = var_a) = 10, 'ledger insert updates inventory');
  perform t.fails(format($q$insert into public.stock_movements (business_id,branch_id,variant_id,movement_type,quantity_delta) values (%L,%L,%L,'sale',-11)$q$, biz_a, br_a, var_a), 'negative stock blocked by default');
  perform t.ok((select quantity from public.inventory where variant_id = var_a) = 10, 'failed movement leaves stock unchanged');
  insert into public.stock_movements (business_id, branch_id, variant_id, movement_type, quantity_delta, allow_negative) values (biz_a, br_a, var_a, 'sale', -11, true);
  perform t.ok((select quantity from public.inventory where variant_id = var_a) = -1, 'offline-conflict movement may take stock negative (explicit flag)');
  update public.business_settings set allow_negative_stock = false where business_id = biz_a;
  perform t.fails($q$update public.stock_movements set quantity_delta = 5$q$, 'ledger rows cannot be updated');
  perform t.fails($q$delete from public.stock_movements$q$, 'ledger rows cannot be deleted');
  perform t.fails(format($q$insert into public.stock_movements (business_id,branch_id,variant_id,movement_type,quantity_delta) values (%L,%L,%L,'adjustment',1)$q$, biz_b, br_a, var_a), 'ledger rejects cross-tenant branch/variant');

  -- owner safeguards
  perform t.as_user(alice);
  perform t.fails(format($q$delete from public.business_memberships where business_id=%L and user_id=%L$q$, biz_a, alice), 'cannot remove the last owner');
  perform t.fails(format($q$update public.business_memberships set status='suspended' where business_id=%L and user_id=%L$q$, biz_a, alice), 'cannot suspend the last owner');
  reset role;

  -- audit trail
  perform t.ok((select count(*) from public.audit_logs where business_id = biz_a and entity_type = 'products') >= 1, 'product creation audited');
  perform t.as_user(carol);
  perform t.ok(t.count('select 1 from public.audit_logs') = 0, 'cashier cannot read audit log');
  reset role;
  perform t.as_user(dave);
  perform t.ok(t.count('select 1 from public.audit_logs') > 0, 'manager can read audit log');
  perform t.ok(t.count(format('select 1 from public.audit_logs where business_id=%L', biz_b)) = 0, 'audit log isolated per business');
  perform t.fails($q$delete from public.audit_logs$q$, 'audit log cannot be deleted');
  reset role;
  perform t.fails($q$update public.audit_logs set action='x'$q$, 'audit log cannot be edited (even by owner role)');

  -- currency lock (alice's business has a variant by now)
  perform t.as_user(alice);
  perform t.fails(format($q$update public.businesses set currency='ZAR' where id=%L$q$, biz_a), 'currency cannot change once products exist');
  reset role;
  perform t.as_user(bob);
  update public.businesses set currency = 'ZAR' where id = biz_b;
  perform t.ok((select currency from public.businesses where id = biz_b) = 'ZAR', 'currency can change while business has no data');
  reset role;

  -- other-tenant users never see platform tables
  perform t.as_user(alice);
  perform t.fails($q$select * from public.platform_admins$q$, 'platform_admins not exposed');
  perform t.fails($q$select * from public.receipt_counters$q$, 'receipt_counters not exposed');
  reset role;
end $$;
