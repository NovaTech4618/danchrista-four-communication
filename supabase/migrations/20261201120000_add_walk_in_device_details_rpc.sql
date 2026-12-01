-- Add an additive walk-in repair RPC that records device identifiers separately.
-- Keep the established repair RPC intact for older clients and workflows.
create or replace function public.create_walk_in_repair_with_device_details(
  p_customer_name text,
  p_phone text,
  p_device_type text,
  p_brand text,
  p_model text,
  p_serial_number text default null,
  p_color text default null,
  p_issue text default '',
  p_technician text default null,
  p_estimated_cost numeric default null,
  p_deposit numeric default 0,
  p_payment_method text default 'Cash',
  p_priority text default 'Normal',
  p_expected_completion_date date default null,
  p_service_type text default 'Standard Repair',
  p_imei text default null,
  p_storage text default null,
  p_physical_condition text default null
)
returns table(repair_id uuid, customer_id uuid, device_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result record;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select *
  into v_result
  from public.create_walk_in_repair(
    p_customer_name,
    p_phone,
    p_device_type,
    p_brand,
    p_model,
    p_serial_number,
    p_color,
    p_issue,
    p_technician,
    p_estimated_cost,
    p_deposit,
    p_payment_method,
    p_priority,
    p_expected_completion_date,
    p_service_type
  );

  if v_result.device_id is null then
    raise exception 'The phone record could not be created';
  end if;

  update public.devices
  set imei = nullif(btrim(coalesce(p_imei, '')), ''),
      storage = nullif(btrim(coalesce(p_storage, '')), ''),
      physical_condition = nullif(btrim(coalesce(p_physical_condition, '')), '')
  where id = v_result.device_id
    and company_id = public.get_my_company_id();

  if not found then
    raise exception 'The created phone record could not be updated';
  end if;

  return query
  select v_result.repair_id, v_result.customer_id, v_result.device_id;
end;
$$;

revoke all on function public.create_walk_in_repair_with_device_details(text,text,text,text,text,text,text,text,text,numeric,numeric,text,text,date,text,text,text,text) from public, anon;
grant execute on function public.create_walk_in_repair_with_device_details(text,text,text,text,text,text,text,text,text,numeric,numeric,text,text,date,text,text,text,text) to authenticated;
