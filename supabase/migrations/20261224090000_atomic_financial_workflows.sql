-- Atomic financial operations for Amezing Limited.
-- All functions run in a single PostgreSQL transaction per RPC call.

create or replace function public.record_customer_balance_payment(
  p_customer_id uuid,
  p_amount numeric,
  p_payment_method text default 'cash'
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_user uuid := auth.uid();
  v_company uuid;
  v_invoice record;
  v_paid numeric(14,2);
  v_balance numeric(14,2);
  v_remaining numeric(14,2) := round(coalesce(p_amount, 0), 2);
  v_allocation numeric(14,2);
  v_allocations jsonb := '[]'::jsonb;
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission('payments.manage') then raise exception 'Permission denied'; end if;
  v_company := public.get_my_company_id();
  if v_company is null then raise exception 'Company not found'; end if;
  if p_customer_id is null then raise exception 'Customer is required'; end if;
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) <> p_amount then
    raise exception 'Payment amount must be a positive amount with no more than two decimal places';
  end if;
  if lower(trim(coalesce(p_payment_method, ''))) not in ('cash','transfer','pos','other') then
    raise exception 'Invalid payment method';
  end if;
  if not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.company_id = v_company
  ) then raise exception 'Customer not found'; end if;

  -- Lock every eligible invoice in a stable order. The nested payment RPC
  -- rechecks its own balance and branch permissions; any failure rolls back
  -- the entire allocation because this function is one transaction.
  for v_invoice in
    select i.id, i.total, i.branch_id
    from public.invoices i
    where i.company_id = v_company
      and i.customer_id = p_customer_id
      and i.status <> 'void'
      and (i.branch_id is null or public.user_has_branch_access(i.branch_id))
    order by i.issued_at asc, i.created_at asc, i.id asc
    for update
  loop
    exit when v_remaining <= 0;
    select coalesce(sum(ip.amount), 0)::numeric(14,2)
      into v_paid
    from public.invoice_payments ip
    where ip.company_id = v_company and ip.invoice_id = v_invoice.id;

    v_balance := greatest(round(v_invoice.total - v_paid, 2), 0);
    if v_balance <= 0 then continue; end if;

    v_allocation := least(v_remaining, v_balance);
    perform public.record_invoice_payment(
      v_invoice.id,
      v_allocation,
      lower(trim(p_payment_method)),
      'Payment recorded from Owed & Owing',
      gen_random_uuid(),
      null
    );
    v_remaining := v_remaining - v_allocation;
    v_allocations := v_allocations || jsonb_build_array(
      jsonb_build_object('invoice_id', v_invoice.id, 'amount', v_allocation)
    );
  end loop;

  if v_remaining > 0 then
    raise exception 'Payment exceeds the customer outstanding balance by %', v_remaining;
  end if;

  return jsonb_build_object(
    'customer_id', p_customer_id,
    'amount_paid', p_amount,
    'allocations', v_allocations
  );
end;
$function$;

create or replace function public.add_supplier_payable_item_atomic(
  p_payable_id uuid,
  p_item_name text,
  p_quantity numeric,
  p_unit_value numeric
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_user uuid := auth.uid();
  v_company uuid;
  v_branch uuid;
  v_status text;
  v_agreed numeric(14,2);
  v_item_count integer;
  v_new_agreed numeric(14,2);
  v_line_total numeric(14,2);
  v_item_id uuid;
  v_paid numeric(14,2);
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission('payments.manage') then raise exception 'Permission denied'; end if;
  v_company := public.get_my_company_id();
  if v_company is null then raise exception 'Company not found'; end if;
  if nullif(trim(coalesce(p_item_name,'')), '') is null then raise exception 'Item name is required'; end if;
  if p_quantity is null or p_quantity <= 0 or p_unit_value is null or p_unit_value < 0 then
    raise exception 'Invalid item quantity or value';
  end if;
  v_line_total := round(p_quantity * p_unit_value, 2);
  if v_line_total <= 0 then raise exception 'Item value must be greater than zero'; end if;

  select branch_id, status, agreed_amount into v_branch, v_status, v_agreed
  from public.supplier_payables
  where id = p_payable_id and company_id = v_company
  for update;
  if not found then raise exception 'Credit account not found'; end if;
  if v_status = 'cancelled' then raise exception 'Cannot add items to a cancelled credit account'; end if;
  if v_branch is not null and not public.user_has_branch_access(v_branch) then
    raise exception 'Branch access denied';
  end if;

  select count(*)::integer into v_item_count
  from public.supplier_payable_items
  where company_id = v_company and payable_id = p_payable_id;

  insert into public.supplier_payable_items(company_id, payable_id, item_name, quantity, unit_value)
  values (v_company, p_payable_id, trim(p_item_name), p_quantity, p_unit_value)
  returning id into v_item_id;

  v_new_agreed := v_agreed + case when v_item_count = 0 then 0 else v_line_total end;

  select coalesce(sum(amount),0)::numeric(14,2) into v_paid
  from public.supplier_payable_payments
  where company_id = v_company and payable_id = p_payable_id;

  update public.supplier_payables
  set agreed_amount = v_new_agreed,
      status = case
        when v_paid >= v_new_agreed then 'paid'
        when v_paid > 0 then 'part_paid'
        else 'open'
      end,
      updated_at = now()
  where id = p_payable_id and company_id = v_company;

  return v_item_id;
end;
$function$;

create or replace function public.record_supplier_payable_payment_atomic(
  p_payable_id uuid,
  p_amount numeric,
  p_payment_method text default 'cash',
  p_note text default null,
  p_paid_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_user uuid := auth.uid();
  v_company uuid;
  v_branch uuid;
  v_status text;
  v_agreed numeric(14,2);
  v_paid numeric(14,2);
  v_payment_id uuid;
  v_method text := lower(trim(coalesce(p_payment_method,'')));
begin
  if v_user is null then raise exception 'Not authenticated'; end if;
  if not public.has_permission('payments.manage') then raise exception 'Permission denied'; end if;
  v_company := public.get_my_company_id();
  if v_company is null then raise exception 'Company not found'; end if;
  if p_amount is null or p_amount <= 0 or round(p_amount,2) <> p_amount then
    raise exception 'Payment amount must be positive and have no more than two decimal places';
  end if;
  if v_method not in ('cash','transfer','pos','other') then raise exception 'Invalid payment method'; end if;
  if p_paid_at is not null and p_paid_at > now() then raise exception 'Payment date cannot be in the future'; end if;

  select branch_id, status, agreed_amount
    into v_branch, v_status, v_agreed
  from public.supplier_payables
  where id = p_payable_id and company_id = v_company
  for update;
  if not found then raise exception 'Credit account not found'; end if;
  if v_status = 'cancelled' then raise exception 'Cannot pay a cancelled credit account'; end if;
  if v_branch is not null and not public.user_has_branch_access(v_branch) then
    raise exception 'Branch access denied';
  end if;

  select coalesce(sum(amount),0)::numeric(14,2) into v_paid
  from public.supplier_payable_payments
  where company_id = v_company and payable_id = p_payable_id;
  if p_amount > greatest(v_agreed - v_paid, 0) then
    raise exception 'Payment exceeds outstanding credit balance. Remaining: %', greatest(v_agreed-v_paid,0);
  end if;

  insert into public.supplier_payable_payments(
    company_id, payable_id, amount, payment_method, note, paid_at, created_by
  ) values (
    v_company, p_payable_id, p_amount, v_method,
    nullif(trim(coalesce(p_note,'')),''), coalesce(p_paid_at, now()), v_user
  ) returning id into v_payment_id;

  return v_payment_id;
end;
$function$;

revoke all on function public.record_customer_balance_payment(uuid,numeric,text) from public, anon;
grant execute on function public.record_customer_balance_payment(uuid,numeric,text) to authenticated;
revoke all on function public.add_supplier_payable_item_atomic(uuid,text,numeric,numeric) from public, anon;
grant execute on function public.add_supplier_payable_item_atomic(uuid,text,numeric,numeric) to authenticated;
revoke all on function public.record_supplier_payable_payment_atomic(uuid,numeric,text,text,timestamptz) from public, anon;
grant execute on function public.record_supplier_payable_payment_atomic(uuid,numeric,text,text,timestamptz) to authenticated;

-- Remove unnecessary anonymous execution from sensitive SECURITY DEFINER RPCs.
revoke all on function public.create_sale(uuid,text,text,numeric,text,text,jsonb,uuid,uuid,numeric) from public, anon;
grant execute on function public.create_sale(uuid,text,text,numeric,text,text,jsonb,uuid,uuid,numeric) to authenticated;
revoke all on function public.request_sale_price_override(uuid,text,text,numeric,text,text,jsonb,text) from public, anon;
grant execute on function public.request_sale_price_override(uuid,text,text,numeric,text,text,jsonb,text) to authenticated;
revoke all on function public.create_walk_in_repair(text,text,text,text,text,text,text,text,text,numeric,numeric,text,text,date) from public, anon;
grant execute on function public.create_walk_in_repair(text,text,text,text,text,text,text,text,text,numeric,numeric,text,text,date) to authenticated;
revoke all on function public.create_walk_in_repair(text,text,text,text,text,text,text,text,text,numeric,numeric,text,text,date,text) from public, anon;
grant execute on function public.create_walk_in_repair(text,text,text,text,text,text,text,text,text,numeric,numeric,text,text,date,text) to authenticated;
