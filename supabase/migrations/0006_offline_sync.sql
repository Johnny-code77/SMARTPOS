-- Offline selling support.
-- sync_offline_sale wraps complete_sale for sales rung up on a device without a connection:
--   * requires a plausible offline_created_at and backdates completed_at to when the sale really happened,
--   * the device's expected_total is compared with what the SERVER priced; a difference is flagged for manager review
--     (the server price is still the one recorded; client prices are never trusted),
--   * retries are safe: complete_sale is idempotent on client_sale_id.
alter table public.synchronization_records add column reviewed_at timestamptz, add column reviewed_by uuid references auth.users(id);
create index on public.synchronization_records (business_id, status) where status = 'conflict' and reviewed_at is null;

create function public.sync_offline_sale(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare off timestamptz; exp bigint; res jsonb; cid uuid; begin
  if auth.uid() is null then raise exception 'Not authenticated' using errcode = '28000'; end if;
  begin
    off := nullif(p->>'offline_created_at','')::timestamptz; exp := nullif(p->>'expected_total','')::bigint; cid := (p->>'client_sale_id')::uuid;
  exception when others then raise exception 'Invalid offline sale data' using errcode = '22023'; end;
  if off is null then raise exception 'Offline sales need the time they were made' using errcode = '22023'; end if;
  if off > now() + interval '10 minutes' or off < now() - interval '45 days' then
    raise exception 'The offline sale time is outside the allowed window (45 days)' using errcode = '22023'; end if;
  res := public.complete_sale(p_business, p - 'expected_total');
  if not (res->>'duplicate')::boolean then
    update public.sales set completed_at = off where id = (res->>'sale_id')::uuid;
    if exp is not null and exp <> (res->>'total')::bigint then
      update public.synchronization_records set status = 'conflict',
        detail = coalesce(detail, '{}'::jsonb) || jsonb_build_object('price_mismatch', true, 'expected_total', exp, 'recorded_total', (res->>'total')::bigint)
      where business_id = p_business and entity_type = 'sale' and client_id = cid;
      res := res || jsonb_build_object('price_mismatch', true, 'expected_total', exp);
    end if;
  end if;
  return res; end $$;

create function public.review_sync_record(p_business uuid, p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not (public.has_permission(p_business, 'inventory.adjust') or public.has_permission(p_business, 'sales.cancel')) then
    raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.synchronization_records set reviewed_at = now(), reviewed_by = auth.uid()
  where id = p_id and business_id = p_business and status = 'conflict' and reviewed_at is null;
  if not found then raise exception 'Nothing to review' using errcode = 'P0002'; end if;
  insert into public.audit_logs (business_id, actor_id, action, entity_type, entity_id) values (p_business, auth.uid(), 'review', 'synchronization_records', p_id::text); end $$;

revoke all on function public.sync_offline_sale(uuid, jsonb), public.review_sync_record(uuid, uuid) from public, anon;
grant execute on function public.sync_offline_sale(uuid, jsonb), public.review_sync_record(uuid, uuid) to authenticated;
