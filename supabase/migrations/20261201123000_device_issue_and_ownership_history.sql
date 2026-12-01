-- Phone record issue, ownership and sale-link history.
alter table public.devices add column if not exists ownership_status text not null default 'customer_owned';
alter table public.devices drop constraint if exists devices_ownership_status_check;
alter table public.devices add constraint devices_ownership_status_check check (ownership_status in ('customer_owned','swapped_out'));

create table if not exists public.device_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  branch_id uuid references public.branches(id),
  device_id uuid not null references public.devices(id),
  related_device_id uuid references public.devices(id),
  related_sale_item_id uuid references public.sale_items(id),
  event_type text not null check (event_type in ('issue','note','ownership_transfer','swap','sale_link')),
  title text not null,
  details text,
  previous_customer_id uuid references public.customers(id),
  new_customer_id uuid references public.customers(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists device_events_device_created_idx on public.device_events(company_id,device_id,created_at desc);
create index if not exists device_events_related_device_idx on public.device_events(company_id,related_device_id,created_at desc);
create table if not exists public.device_sale_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  device_id uuid not null references public.devices(id),
  sale_item_id uuid not null references public.sale_items(id),
  linked_by uuid references auth.users(id),
  linked_at timestamptz not null default now(),
  constraint device_sale_links_device_sale_item_unique unique(device_id,sale_item_id)
);
create index if not exists device_sale_links_device_linked_idx on public.device_sale_links(company_id,device_id,linked_at desc);
alter table public.device_sale_links drop constraint if exists device_sale_links_device_unique;
alter table public.device_sale_links drop constraint if exists device_sale_links_sale_item_unique;
do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.device_sale_links'::regclass
      and conname='device_sale_links_device_sale_item_unique'
  ) then
    alter table public.device_sale_links
      add constraint device_sale_links_device_sale_item_unique unique(device_id,sale_item_id);
  end if;
end
$migration$;

alter table public.device_events enable row level security;
alter table public.device_sale_links enable row level security;
drop policy if exists device_events_company_select on public.device_events;
create policy device_events_company_select on public.device_events for select to authenticated using (company_id=public.get_my_company_id());
drop policy if exists device_sale_links_company_select on public.device_sale_links;
create policy device_sale_links_company_select on public.device_sale_links for select to authenticated using (company_id=public.get_my_company_id() and (public.has_permission('sales.manage') or public.has_permission('reports.view')));
revoke all on public.device_events,public.device_sale_links from anon,authenticated;
grant select on public.device_events,public.device_sale_links to authenticated;

create or replace function public.record_device_event(p_device_id uuid,p_event_type text,p_title text,p_details text default null,p_related_device_id uuid default null,p_new_customer_id uuid default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_user uuid:=auth.uid(); v_company uuid; v_old_customer uuid; v_replacement_customer uuid; v_branch uuid; v_event_id uuid;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 v_company:=public.get_my_company_id();
 if v_company is null then raise exception 'Company not found'; end if;
 if p_event_type not in ('issue','note','ownership_transfer','swap') then raise exception 'Unsupported phone event type'; end if;
 if p_event_type in ('issue','note') and not public.has_permission('repairs.manage') then raise exception 'You do not have permission to record phone issues'; end if;
 if p_event_type in ('ownership_transfer','swap') and not public.has_permission('sales.manage') then raise exception 'You do not have permission to change phone ownership'; end if;
 if nullif(btrim(coalesce(p_title,'')),'') is null then raise exception 'A title is required'; end if;
 select customer_id into v_old_customer from public.devices where id=p_device_id and company_id=v_company for update;
 if not found then raise exception 'Phone record not found'; end if;
 select ub.branch_id into v_branch from public.user_branches ub join public.branches b on b.id=ub.branch_id and b.company_id=v_company where ub.profile_id=v_user order by ub.created_at asc limit 1;
 if p_event_type='ownership_transfer' then
  if p_new_customer_id is null or not exists(select 1 from public.customers where id=p_new_customer_id and company_id=v_company) then raise exception 'Choose a valid new customer'; end if;
  update public.devices set customer_id=p_new_customer_id,ownership_status='customer_owned' where id=p_device_id and company_id=v_company;
 elsif p_event_type='swap' then
  if p_related_device_id is null or p_related_device_id=p_device_id then raise exception 'Choose a different replacement phone'; end if;
  if p_new_customer_id is null or not exists(select 1 from public.customers where id=p_new_customer_id and company_id=v_company) then raise exception 'Choose the customer receiving the replacement phone'; end if;
  select customer_id into v_replacement_customer from public.devices where id=p_related_device_id and company_id=v_company and ownership_status='customer_owned' for update;
  if not found then raise exception 'Active replacement phone record not found'; end if;
  update public.devices set ownership_status='swapped_out' where id=p_device_id and company_id=v_company;
  update public.devices set customer_id=p_new_customer_id,ownership_status='customer_owned' where id=p_related_device_id and company_id=v_company;
 end if;
 insert into public.device_events(company_id,branch_id,device_id,related_device_id,event_type,title,details,previous_customer_id,new_customer_id,created_by)
 values(v_company,v_branch,p_device_id,p_related_device_id,p_event_type,btrim(p_title),nullif(btrim(coalesce(p_details,'')),''),v_old_customer,case when p_event_type='swap' then null else p_new_customer_id end,v_user) returning id into v_event_id;
 if p_event_type='swap' then
  insert into public.device_events(company_id,branch_id,device_id,related_device_id,event_type,title,details,previous_customer_id,new_customer_id,created_by)
  values(v_company,v_branch,p_related_device_id,p_device_id,'swap','Received as replacement','This phone was assigned as the replacement device.',v_replacement_customer,p_new_customer_id,v_user);
 end if;
 return v_event_id;
end; $$;
revoke all on function public.record_device_event(uuid,text,text,text,uuid,uuid) from public,anon;
grant execute on function public.record_device_event(uuid,text,text,text,uuid,uuid) to authenticated;

create or replace function public.link_device_to_sale_item(p_device_id uuid,p_sale_item_id uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare
 v_user uuid:=auth.uid(); v_company uuid; v_customer uuid; v_sale_customer uuid;
 v_qty integer; v_linked_count integer; v_category text; v_item_type text;
 v_link_id uuid; v_sale_id uuid; v_branch uuid; v_item_name text;
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 v_company:=public.get_my_company_id();
 if not public.has_permission('sales.manage') then raise exception 'You do not have permission to link sold phones'; end if;
 select d.customer_id into v_customer from public.devices d where d.id=p_device_id and d.company_id=v_company and d.ownership_status='customer_owned' for update;
 if not found then raise exception 'Active customer-owned phone record not found'; end if;
 select si.sale_id,si.quantity,s.customer_id,i.category,i.item_type,s.branch_id,i.item_name
 into v_sale_id,v_qty,v_sale_customer,v_category,v_item_type,v_branch,v_item_name
 from public.sale_items si join public.sales s on s.id=si.sale_id and s.company_id=v_company join public.inventory i on i.id=si.inventory_id and i.company_id=v_company
 where si.id=p_sale_item_id and si.company_id=v_company for update of si;
 if not found then raise exception 'Sale item not found'; end if;
 if v_branch is not null and not public.user_has_branch_access(v_branch) then raise exception 'Branch access denied'; end if;
 if lower(coalesce(v_category,'')) not in ('phones','mobile phones') and lower(coalesce(v_item_type,''))<>'gadget' then raise exception 'This sale item is not classified as a phone or gadget'; end if;
 if v_sale_customer is null or v_sale_customer<>v_customer then raise exception 'The sale customer must match the current phone owner'; end if;
 if exists(select 1 from public.device_sale_links where device_id=p_device_id and sale_item_id=p_sale_item_id) then raise exception 'This phone is already linked to that sale item'; end if;
 select count(*) into v_linked_count from public.device_sale_links where sale_item_id=p_sale_item_id;
 if v_linked_count>=v_qty then raise exception 'All units in this sale item are already linked to phone records'; end if;
 insert into public.device_sale_links(company_id,device_id,sale_item_id,linked_by) values(v_company,p_device_id,p_sale_item_id,v_user) returning id into v_link_id;
 insert into public.device_events(company_id,device_id,related_sale_item_id,event_type,title,details,previous_customer_id,new_customer_id,created_by)
 values(v_company,p_device_id,p_sale_item_id,'sale_link','Linked to sale','Linked '||coalesce(v_item_name,'phone item')||' to sale '||left(v_sale_id::text,8),v_customer,v_customer,v_user);
 return v_link_id;
end; $$;
revoke all on function public.link_device_to_sale_item(uuid,uuid) from public,anon;
grant execute on function public.link_device_to_sale_item(uuid,uuid) to authenticated;
