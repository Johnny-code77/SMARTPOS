-- Stored amounts are integer minor units of the business currency. Changing currency once any price or sale exists
-- would silently reinterpret every stored amount, so it is refused at the database level.
create function public.lock_currency_after_use() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.currency is distinct from old.currency and (
       exists (select 1 from public.product_variants where business_id = old.id)
    or exists (select 1 from public.sales where business_id = old.id)
    or exists (select 1 from public.expenses where business_id = old.id)) then
    raise exception 'Currency cannot be changed after products, sales or expenses exist' using errcode = 'P0001';
  end if;
  return new; end $$;
create trigger lock_currency before update of currency on public.businesses
  for each row execute function public.lock_currency_after_use();
