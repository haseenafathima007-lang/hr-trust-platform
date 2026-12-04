-- Phase 7: plain-language reports (RPT-1..RPT-5, ADR-003).
--
-- The model never writes SQL. The server sends a validated query spec (jsonb) to run_report(),
-- which builds the statement itself:
--   * identifiers come only from the allow-list in report_fields() (the column name written into
--     the SQL is the allow-list's own string, never the caller's), view names from a CASE, and
--     operators, functions, casts and sort directions from fixed CASE branches;
--   * every value stays inside the spec and is read at run time through the single bound
--     parameter $1 (for example ($1->'filters'->0->>'value')::date), so no value is ever spliced
--     into the SQL text;
--   * run_report() is SECURITY INVOKER over security_invoker views: the caller's RLS applies (RPT-2).
-- report_sql() re-validates everything, because any signed-in user can call run_report() directly.

create function public.report_fields()
returns table(view_name text, field text, field_type text)
language sql immutable set search_path = public as $$
  values
    ('employees','id','text'), ('employees','department','text'), ('employees','designation','text'),
    ('employees','location','text'), ('employees','status','enum'), ('employees','date_of_joining','date'),
    ('employees','date_of_exit','date'), ('employees','manager_id','text'),
    ('leave','employee_id','text'), ('leave','department','text'), ('leave','leave_type_code','enum'),
    ('leave','start_date','date'), ('leave','end_date','date'), ('leave','days','number'),
    ('leave','status','enum'), ('leave','created_at','date'), ('leave','decided_at','date'),
    ('attendance','employee_id','text'), ('attendance','department','text'), ('attendance','date','date'),
    ('attendance','status','enum')
$$;

create function public.report_sql(p jsonb) returns text
language plpgsql stable set search_path = public as $$
declare
  v_view text := p->>'view';
  v_rel text;
  v_fn text := p->'metric'->>'fn';
  v_value text;
  v_select text[] := array[]::text[];
  v_group text[] := array[]::text[];
  v_where text[] := array[]::text[];
  v_g1 text := 'null::text'; v_g2 text := 'null::text'; v_bucket text := 'null::date';
  v_order text;
  v_dir text;
  f record;
  v_col text; v_type text; v_cast text; v_op text; v_val jsonb; v_ref text; v_one text;
  i int;
begin
  if jsonb_typeof(p) <> 'object' then raise exception 'Invalid spec' using errcode = '22023'; end if;
  v_rel := case v_view when 'employees' then 'v_report_employees' when 'leave' then 'v_report_leave'
                       when 'attendance' then 'v_report_attendance' end;
  if v_rel is null then raise exception 'Unknown view' using errcode = '22023'; end if;

  -- Metric. count needs no field; count_distinct any allowed field; sum/avg only number fields.
  if v_fn = 'count' then
    v_value := 'count(*)::numeric';
  elsif v_fn in ('count_distinct','sum','avg') then
    select r.field, r.field_type into v_col, v_type from report_fields() r
    where r.view_name = v_view and r.field = p->'metric'->>'field';
    if v_col is null then raise exception 'Unknown metric field' using errcode = '22023'; end if;
    if v_fn = 'count_distinct' then v_value := format('count(distinct %I)::numeric', v_col);
    elsif v_type <> 'number' then raise exception 'sum and avg need a number field' using errcode = '22023';
    elsif v_fn = 'sum' then v_value := format('coalesce(sum(%I), 0)::numeric', v_col);
    else v_value := format('round(avg(%I)::numeric, 2)', v_col);
    end if;
  else
    raise exception 'Unknown metric' using errcode = '22023';
  end if;

  -- Group by: at most 2 allowed fields.
  if p ? 'groupBy' and jsonb_typeof(p->'groupBy') = 'array' then
    if jsonb_array_length(p->'groupBy') > 2 then raise exception 'At most 2 groups' using errcode = '22023'; end if;
    for i in 0 .. jsonb_array_length(p->'groupBy') - 1 loop
      v_col := null;
      select r.field into v_col from report_fields() r where r.view_name = v_view and r.field = p->'groupBy'->>i;
      if v_col is null then raise exception 'Unknown group field' using errcode = '22023'; end if;
      if i = 0 then v_g1 := format('%I::text', v_col); else v_g2 := format('%I::text', v_col); end if;
      v_group := v_group || format('%I', v_col);
    end loop;
  elsif p ? 'groupBy' and jsonb_typeof(p->'groupBy') <> 'null' then
    raise exception 'groupBy must be a list' using errcode = '22023';
  end if;

  -- Time bucket: a date field and week | month | quarter.
  if p ? 'timeBucket' and jsonb_typeof(p->'timeBucket') = 'object' then
    v_col := null;
    select r.field into v_col from report_fields() r
    where r.view_name = v_view and r.field = p->'timeBucket'->>'field' and r.field_type = 'date';
    if v_col is null then raise exception 'timeBucket needs a date field' using errcode = '22023'; end if;
    v_bucket := case p->'timeBucket'->>'unit'
      when 'week' then format('date_trunc(''week'', %I::date)::date', v_col)
      when 'month' then format('date_trunc(''month'', %I::date)::date', v_col)
      when 'quarter' then format('date_trunc(''quarter'', %I::date)::date', v_col) end;
    if v_bucket is null then raise exception 'Unknown time unit' using errcode = '22023'; end if;
    v_group := v_group || v_bucket;
  end if;

  -- Filters: at most 6. Values are referenced through $1, never inlined.
  if p ? 'filters' and jsonb_typeof(p->'filters') = 'array' then
    if jsonb_array_length(p->'filters') > 6 then raise exception 'At most 6 filters' using errcode = '22023'; end if;
    for i in 0 .. jsonb_array_length(p->'filters') - 1 loop
      v_col := null; v_type := null;
      select r.field, r.field_type into v_col, v_type from report_fields() r
      where r.view_name = v_view and r.field = p->'filters'->i->>'field';
      if v_col is null then raise exception 'Unknown filter field' using errcode = '22023'; end if;
      v_op := p->'filters'->i->>'op';
      v_val := p->'filters'->i->'value';
      v_cast := case v_type when 'date' then 'date' when 'number' then 'numeric' else 'text' end;
      v_ref := format('$1->''filters''->%s->''value''', i);
      if not (
        (v_type in ('text','enum') and v_op in ('eq','neq','in')) or
        (v_type = 'text' and v_op = 'contains') or
        (v_type in ('date','number') and v_op in ('eq','neq','gte','lte','between','in'))) then
        raise exception 'Operator not allowed for this field' using errcode = '22023';
      end if;
      if v_op in ('in','between') then
        if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) = 0 or jsonb_array_length(v_val) > 50
           or (v_op = 'between' and jsonb_array_length(v_val) <> 2)
           or exists(select 1 from jsonb_array_elements(v_val) x where jsonb_typeof(x) not in ('string','number')) then
          raise exception 'Invalid list value' using errcode = '22023';
        end if;
      elsif jsonb_typeof(v_val) not in ('string','number') then
        raise exception 'Invalid value' using errcode = '22023';
      end if;
      -- v_ref is the filter's value inside the bound spec; v_one is that value as text.
      v_one := format('(%s #>> ''{}'')', v_ref);
      v_where := v_where || case v_op
        when 'eq' then format('%I::%s = %s::%s', v_col, v_cast, v_one, v_cast)
        when 'neq' then format('%I::%s is distinct from %s::%s', v_col, v_cast, v_one, v_cast)
        when 'gte' then format('%I::%s >= %s::%s', v_col, v_cast, v_one, v_cast)
        when 'lte' then format('%I::%s <= %s::%s', v_col, v_cast, v_one, v_cast)
        when 'between' then format('%I::%s between (%s->>0)::%s and (%s->>1)::%s', v_col, v_cast, v_ref, v_cast, v_ref, v_cast)
        when 'in' then format('%I::%s = any(array(select x::%s from jsonb_array_elements_text(%s) x))', v_col, v_cast, v_cast, v_ref)
        when 'contains' then format('strpos(lower(%I::text), lower(%s)) > 0', v_col, v_one)
      end;
    end loop;
  elsif p ? 'filters' and jsonb_typeof(p->'filters') <> 'null' then
    raise exception 'filters must be a list' using errcode = '22023';
  end if;

  -- Order: by value or by group (bucket first, else the first group); asc | desc only.
  v_dir := case coalesce(p->'orderBy'->>'dir', '') when 'asc' then 'asc' when 'desc' then 'desc' when '' then null end;
  if p->'orderBy' is not null and jsonb_typeof(p->'orderBy') = 'object' and v_dir is null then
    raise exception 'Unknown sort direction' using errcode = '22023';
  end if;
  v_order := case coalesce(p->'orderBy'->>'by', '')
    when 'value' then 'value ' || coalesce(v_dir, 'desc')
    when 'group' then case when v_bucket <> 'null::date' then 'bucket ' when v_g1 <> 'null::text' then 'g1 ' else 'value ' end || coalesce(v_dir, 'asc')
    when '' then case when v_bucket <> 'null::date' then 'bucket asc, g1 asc' when v_g1 <> 'null::text' then 'value desc, g1 asc' else 'value desc' end
  end;
  if v_order is null then raise exception 'Unknown sort' using errcode = '22023'; end if;

  if p ? 'limit' and (jsonb_typeof(p->'limit') <> 'number' or (p->>'limit')::numeric not between 1 and 100) then
    raise exception 'limit must be 1 to 100' using errcode = '22023';
  end if;

  return format(
    'select %s as g1, %s as g2, %s as bucket, %s as value from public.%I%s%s order by %s nulls last limit coalesce(($1->>''limit'')::int, 50)',
    v_g1, v_g2, v_bucket, v_value, v_rel,
    case when cardinality(v_where) > 0 then ' where ' || array_to_string(v_where, ' and ') else '' end,
    case when cardinality(v_group) > 0 then ' group by ' || array_to_string(v_group, ', ') else '' end,
    v_order);
end;
$$;

-- RPT-1/2: runs the compiled spec with the caller's privileges (RLS applies through the
-- security_invoker views). The only parameter is the spec itself.
create function public.run_report(p jsonb)
returns table(g1 text, g2 text, bucket date, value numeric)
language plpgsql stable security invoker set search_path = public as $$
begin
  return query execute report_sql(p) using p;
end;
$$;

revoke all on function public.report_fields() from public, anon;
revoke all on function public.report_sql(jsonb) from public, anon;
revoke all on function public.run_report(jsonb) from public, anon;
grant execute on function public.report_fields() to authenticated;
grant execute on function public.report_sql(jsonb) to authenticated;
grant execute on function public.run_report(jsonb) to authenticated;
