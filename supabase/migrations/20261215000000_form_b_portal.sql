-- Form B as the University of Bamenda's portal prints it (checked against real forms, Dec 2026).
--
-- Each line reads "S/N CODE TITLE CREDITS STATUS [lecturers]"; the header gives the name,
-- "Matriculation N°", major, department, semester and academic year; a "Total Credit Value"
-- closes the table.
--
-- 1. The reader takes each line's title and credits, compares the form's own matricule with the
--    student's (exactly, not as a substring), and checks the credits it read against the total.
-- 2. The catalogue learns from Form Bs: a course on a real form that the catalogue doesn't have
--    yet (UBa's prepared list misses many, e.g. every M-Tech course) is added with the form's
--    title and credits, marked as coming from a Form B. It gets no year, so nobody joins it
--    automatically by department and year (carry-overs make a year guess unsafe); students
--    join it through their Form B once a lecturer opens it. Its department is the one that
--    holds the other courses with the same prefix, else the student's own, else the form's
--    department when the name is unique. Missing credits on known entries are filled in.

alter table public.catalogue_courses drop constraint catalogue_courses_source_check;
alter table public.catalogue_courses add constraint catalogue_courses_source_check
  check (source in ('manual', 'import', 'course', 'form_b'));

-- "COMPUTER-AIDED MANUFACTURING II" → "Computer-Aided Manufacturing II" (all-capitals only).
create or replace function public.title_case(p text)
returns text language sql immutable set search_path = public as $$
  select case when p is null or p <> upper(p) then p else (
    select string_agg(
      case
        when n > 1 and lower(w) in ('and', 'of', 'in', 'for', 'to', 'the', 'on', 'with', 'at', 'by', 'from', 'or', 'a', 'an') then lower(w)
        when w ~ '^\(?(I|II|III|IV|V|VI|VII|VIII|IX|X)[[:punct:]]*$' then w
        else initcap(lower(w))
      end, ' ' order by n)
    from regexp_split_to_table(trim(p), '[[:space:]]+') with ordinality t(w, n)
  ) end
$$;

-- The lines of a Form B's table: serial number, code, title, credits, status.
create or replace function public.form_b_rows(p_text text)
returns table (code text, title text, credits numeric, status text)
language plpgsql immutable set search_path = public as $$
declare
  flat text := regexp_replace(upper(coalesce(p_text, '')), '[[:space:]]+', ' ', 'g');
  chunk text;
  m text[];
  t text[];
begin
  flat := regexp_replace(flat, ' TOTAL CREDIT.*$', '');
  for chunk in select x from regexp_split_to_table(flat, ' (?=[0-9]{1,2} [A-Z]{2,6} ?[0-9]{3,4}[A-Z]? )') x loop
    m := regexp_match(chunk, '^([0-9]{1,2}) ([A-Z]{2,6}) ?([0-9]{3,4}[A-Z]?) (.+)$');
    continue when m is null;
    -- The title runs to the first "credits status" pair (lecturers' names follow it).
    t := regexp_match(m[4], '^(.+?) ([0-9]{1,2}(?:\.[0-9])?) ([A-Z]{1,2})(?: |$)');
    continue when t is null or length(trim(t[1])) < 3 or t[2]::numeric > 60;
    code := m[2] || m[3];
    title := left(public.title_case(trim(t[1])), 300);
    credits := t[2]::numeric;
    status := t[3];
    return next;
  end loop;
end;
$$;

create or replace function public.form_b_read(p_text text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  body text := left(coalesce(p_text, ''), 200000);
  up text;
  flat text;
  r record;
  cur uuid;
  cur_no int;
  target_no int;
  target uuid;
  yr record;
  want text;
  years text[];
  i1 int;
  i2 int;
  part text;
  rest text := '';
  cand text[];
  other text[];
  found_codes text[];
  known_any text[];
  form_mat text;
  form_name text;
  form_major text;
  form_dept text;
  total numeric;
begin
  if me is null or not public.mfa_ok() then
    raise exception 'forbidden';
  end if;
  select sr.id, sr.institution_id, sr.matricule into r
  from student_roster sr where sr.claimed_by = me
  order by sr.claimed_at desc nulls last limit 1;
  if r.id is null then
    raise exception 'no_matricule';
  end if;
  up := upper(body);
  flat := regexp_replace(up, '[[:space:]./_-]', '', 'g');

  -- The header, as printed.
  form_mat := (regexp_match(up, 'MATRIC[A-Z]*[[:space:]]*(?:N[°O]|NO|NUMBER)?\.?[[:space:]]*:?[[:space:]]*([A-Z]{2,5}[0-9][A-Z0-9/_-]{3,20})'))[1];
  form_name := (regexp_match(body, 'NAME[[:space:]]*:[ \t]*([^\n:]*)', 'i'))[1];
  form_name := nullif(trim(regexp_replace(form_name, '[ \t]{2,}.*$', '')), '');
  -- As printed (only all-capital text is put in title case).
  form_major := (regexp_match(body, 'MAJOR[[:space:]]*:(.*)', 'i'))[1];
  form_major := nullif(trim(regexp_replace(regexp_replace(form_major, '(MINOR|DEPARTMENT|[A-Z ]+[[:space:]]*:).*$', '', 'i'), '[[:space:]]+', ' ', 'g')), '');
  form_dept := (regexp_match(body, 'DEPARTMENT[[:space:]]*:(.*)', 'i'))[1];
  form_dept := nullif(trim(regexp_replace(regexp_replace(form_dept,
    '((FIRST|SECOND|1ST|2ND|PREMIER|DEUXI[EÈ]ME)[[:space:]]+SEMEST|ACADEMIC|[A-Z ]+:).*$', '', 'i'), '[[:space:]]+', ' ', 'g')), '');
  total := (regexp_match(regexp_replace(up, '[[:space:]]+', ' ', 'g'), 'TOTAL CREDIT[A-Z ]*:? ([0-9]{1,3}(?:\.[0-9])?)'))[1]::numeric;

  cur := public.current_semester(r.institution_id);
  cur_no := coalesce(public.semester_no(cur), 1);
  select y.id, y.label into yr from academic_years y join semesters s on s.academic_year_id = y.id where s.id = cur;
  want := (select m[1] || '-' || m[2] from regexp_matches(coalesce(yr.label, ''), '(20[0-9]{2})[^0-9]+(20[0-9]{2})') m limit 1);
  years := array(select distinct m[1] || '-' || m[2]
                 from regexp_matches(body, '(20[0-9]{2})[[:space:]]*[/–-][[:space:]]*(20[0-9]{2})', 'g') m);

  -- Which semester the form is for, from its headings.
  i1 := regexp_instr(up, '(FIRST|1ST|PREMIER|1ER)[[:space:]]+SEMEST');
  if i1 = 0 then
    i1 := regexp_instr(up, 'SEMEST(ER|RE)[[:space:]]*(1|I|ONE)\M');
  end if;
  i2 := regexp_instr(up, '(SECOND|2ND|DEUXI[EÈ]ME|2E|2[EÈ]ME)[[:space:]]+SEMEST');
  if i2 = 0 then
    i2 := regexp_instr(up, 'SEMEST(ER|RE)[[:space:]]*(2|II|TWO)\M');
  end if;
  if i1 > 0 and i2 = 0 then
    target_no := 1;
    part := up;
  elsif i2 > 0 and i1 = 0 then
    target_no := 2;
    part := up;
  elsif i1 > 0 and i2 > 0 then
    target_no := cur_no;
    if target_no = 1 then
      part := case when i1 < i2 then substr(up, i1, i2 - i1) else substr(up, i1) end;
      rest := case when i2 < i1 then substr(up, i2, i1 - i2) else substr(up, i2) end;
    else
      part := case when i2 < i1 then substr(up, i2, i1 - i2) else substr(up, i2) end;
      rest := case when i1 < i2 then substr(up, i1, i2 - i1) else substr(up, i1) end;
    end if;
  else
    target_no := cur_no;
    part := up;
  end if;
  target := public.catalogue_semester(r.institution_id, target_no);

  -- Course codes as written on the form ("CVLE 2101", "CVLE-2101", "CVLE2101").
  cand := array(select distinct m[1] || m[2]
                from regexp_matches(part, '\m([A-Z]{2,6})[[:space:]]?-?[[:space:]]?([0-9]{3,4}[A-Z]?)\M', 'g') m);
  other := array(select distinct m[1] || m[2]
                 from regexp_matches(rest, '\m([A-Z]{2,6})[[:space:]]?-?[[:space:]]?([0-9]{3,4}[A-Z]?)\M', 'g') m);
  found_codes := array(select cc.code from catalogue_courses cc
                       where cc.institution_id = r.institution_id and cc.retired_at is null and cc.code = any (cand));
  known_any := array(select cc.code from catalogue_courses cc where cc.institution_id = r.institution_id and cc.code = any (cand));

  return jsonb_build_object(
    'roster_id', r.id,
    'institution_id', r.institution_id,
    'matricule', r.matricule,
    'form_matricule', form_mat,
    'matricule_ok', case
      when form_mat is not null then regexp_replace(form_mat, '[/_-]', '', 'g') = upper(regexp_replace(r.matricule, '[[:space:]./_-]', '', 'g'))
      else position(upper(regexp_replace(r.matricule, '[[:space:]./_-]', '', 'g')) in flat) > 0 end,
    'name', public.title_case(form_name),
    'major', public.title_case(form_major),
    'department', public.title_case(form_dept),
    'academic_year_id', yr.id,
    'academic_year', yr.label,
    'years_seen', to_jsonb(years),
    'year_ok', case when cardinality(years) = 0 or want is null then null else want = any (years) end,
    'semester_id', target,
    'semester_no', target_no,
    'semester', (select label from semesters where id = target),
    'credits_form', total,
    'courses', coalesce((
      select jsonb_agg(c order by c ->> 'code') from (
        -- Courses the catalogue has.
        select jsonb_build_object(
                 'catalogue_id', x.id, 'code', x.code, 'title', x.title, 'credits', coalesce(x.credits, fr.credits),
                 'form_credits', fr.credits, 'learned', false,
                 'semester_id', target, 'semester', (select label from semesters where id = target),
                 'course_id', x.course_id,
                 'status', case when x.course_id is null then 'waiting'
                                when exists (select 1 from enrollments e where e.course_id = x.course_id and e.user_id = me) then 'in'
                                else 'joins' end) as c
        from (
          select cc.id, cc.code, cc.title, cc.credits,
                 (select co.id from courses co where co.institution_id = r.institution_id and co.semester_id = target
                    and (co.catalogue_id = cc.id or upper(co.code) = cc.code) order by co.created_at limit 1) as course_id
          from catalogue_courses cc
          where cc.institution_id = r.institution_id and cc.code = any (found_codes)
        ) x
        left join lateral (select f.credits from public.form_b_rows(part) f where f.code = x.code limit 1) fr on true
        union all
        -- Courses printed on the form that the catalogue doesn't have yet: it learns them.
        select jsonb_build_object(
                 'catalogue_id', null, 'code', f.code, 'title', f.title, 'credits', f.credits,
                 'form_credits', f.credits, 'learned', true,
                 'semester_id', target, 'semester', (select label from semesters where id = target),
                 'course_id', null, 'status', 'waiting')
        from (select distinct on (f.code) f.* from public.form_b_rows(part) f
              where not (f.code = any (known_any)) order by f.code limit 20) f
      ) s), '[]'::jsonb),
    'other_semester', to_jsonb(array(select c from unnest(other) c
                                     where exists (select 1 from catalogue_courses cc where cc.institution_id = r.institution_id and cc.code = c)
                                        or exists (select 1 from public.form_b_rows(rest) f where f.code = c)
                                     order by c)),
    'unknown', to_jsonb(array(select c from unnest(cand) c
                              where not (c = any (found_codes))
                                and not exists (select 1 from public.form_b_rows(part) f where f.code = c and not (c = any (known_any)))
                              order by c limit 30))
  );
end;
$$;

-- The department a course learned from a Form B belongs to.
create or replace function public.form_b_department(p_institution uuid, p_code text, p_student uuid, p_form_department text)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  prefix text := (regexp_match(upper(p_code), '^[A-Z]+'))[1];
  deps uuid[];
begin
  -- The department that holds every other course with the same prefix.
  deps := array(select distinct cd.department_id from catalogue_courses cc
                join catalogue_course_departments cd on cd.catalogue_id = cc.id
                where cc.institution_id = p_institution and cc.code like prefix || '%'
                  and cc.code ~ ('^' || prefix || '[0-9]'));
  if cardinality(deps) = 1 then
    return deps[1];
  end if;
  -- The student's own department this year.
  deps := array(select distinct p.department_id from programme_enrollments pe join programmes p on p.id = pe.programme_id
                join semesters s on s.academic_year_id = pe.academic_year_id
                where pe.student_id = p_student and pe.institution_id = p_institution
                  and s.id = public.current_semester(p_institution) and p.department_id is not null);
  if cardinality(deps) = 1 then
    return deps[1];
  end if;
  -- The department named on the form, when only one has that name.
  deps := array(select d.id from departments d where d.institution_id = p_institution
                and upper(regexp_replace(trim(d.name), '[[:space:]]+', ' ', 'g')) = upper(coalesce(p_form_department, '')));
  if cardinality(deps) = 1 then
    return deps[1];
  end if;
  return null;
end;
$$;

-- Registers the form: the catalogue learns new courses first, then as before.
create or replace function public.form_b_apply(p_sha256 text, p_text text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  x jsonb := public.form_b_read(p_text);
  inst uuid := (x ->> 'institution_id')::uuid;
  roster uuid := (x ->> 'roster_id')::uuid;
  yr uuid := (x ->> 'academic_year_id')::uuid;
  sem uuid := (x ->> 'semester_id')::uuid;
  sha text := lower(coalesce(p_sha256, ''));
  joined int;
  removed int;
  waiting int;
  learned int := 0;
  open_ids uuid[];
  c jsonb;
  cid uuid;
  dep uuid;
begin
  if sha !~ '^[0-9a-f]{64}$' or sem is null then
    raise exception 'invalid';
  end if;
  if not (x ->> 'matricule_ok')::boolean then
    raise exception 'form_b_not_yours';
  end if;
  if (x ->> 'year_ok')::boolean is false then
    raise exception 'form_b_wrong_year';
  end if;
  if not public.registration_open(sem) then
    raise exception 'registration_closed';
  end if;
  if not public.student_active(me, sem) then
    raise exception 'not_active';
  end if;
  if jsonb_array_length(x -> 'courses') = 0 then
    raise exception 'form_b_no_courses';
  end if;
  if exists (select 1 from form_b_uploads f where f.institution_id = inst and f.sha256 = sha and f.student_id <> me) then
    raise exception 'form_b_used';
  end if;

  -- The catalogue learns the form's new courses, and missing credits.
  for c in select v from jsonb_array_elements(x -> 'courses') v loop
    if (c ->> 'learned')::boolean then
      cid := null;
      insert into catalogue_courses (institution_id, code, title, level, semester_no, credits, source, created_by)
      values (inst, c ->> 'code', c ->> 'title', null, (x ->> 'semester_no')::smallint, (c ->> 'credits')::numeric, 'form_b', me)
      on conflict do nothing
      returning id into cid;
      if cid is not null then
        learned := learned + 1;
        dep := public.form_b_department(inst, c ->> 'code', me, upper(x ->> 'department'));
        if dep is not null then
          insert into catalogue_course_departments (catalogue_id, department_id) values (cid, dep) on conflict do nothing;
        end if;
      end if;
    elsif c ->> 'form_credits' is not null then
      update catalogue_courses set credits = (c ->> 'form_credits')::numeric
      where id = (c ->> 'catalogue_id')::uuid and credits is null;
    end if;
  end loop;

  delete from roster_courses rc where rc.roster_id = roster and rc.semester_id = sem;
  insert into roster_courses (roster_id, institution_id, course_code, semester_id)
  select roster, inst, v ->> 'code', sem from jsonb_array_elements(x -> 'courses') v
  on conflict do nothing;

  open_ids := array(select (v ->> 'course_id')::uuid from jsonb_array_elements(x -> 'courses') v where v ->> 'course_id' is not null);
  insert into enrollments (institution_id, course_id, user_id, role)
  select inst, id, me, 'student' from unnest(open_ids) id
  on conflict (course_id, user_id) do update set added_by = null
    where enrollments.role = 'student' and enrollments.added_by is not null;
  get diagnostics joined = row_count;

  delete from enrollments e using courses co
  where e.course_id = co.id and e.user_id = me and e.role = 'student' and e.added_by = 'auto'
    and co.semester_id = sem and not (co.id = any (open_ids));
  get diagnostics removed = row_count;
  waiting := (select count(*) from jsonb_array_elements(x -> 'courses') v where v ->> 'course_id' is null);

  insert into form_b_uploads (institution_id, student_id, academic_year_id, sha256, codes)
  values (inst, me, yr, sha, array(select v ->> 'code' from jsonb_array_elements(x -> 'courses') v))
  on conflict (institution_id, sha256) do update set codes = excluded.codes, academic_year_id = excluded.academic_year_id, updated_at = now()
    where form_b_uploads.student_id = me;

  return jsonb_build_object('registered', jsonb_array_length(x -> 'courses'), 'joined', joined,
                            'waiting', waiting, 'removed', removed, 'learned', learned, 'semester', x ->> 'semester');
end;
$$;

-- The catalogue says where an entry came from, so the office can check what Form Bs added.
drop function public.catalogue_search(uuid, text, uuid, int, int, boolean, int, int);
create function public.catalogue_search(
  p_institution uuid, p_query text default '', p_department uuid default null,
  p_level int default null, p_semester int default null, p_mine boolean default false,
  p_offset int default 0, p_limit int default 50
) returns table (
  id uuid, code text, title text, level smallint, semester_no smallint, credits numeric,
  departments text, department_ids uuid[], retired boolean, course_id uuid, teachers text, teaching boolean, students int,
  editable boolean, source text, total bigint
) language plpgsql stable security definer set search_path = public as $$
declare
  q text := coalesce(trim(p_query), '');
begin
  if not (public.is_school_staff(p_institution) or public.is_platform_admin()) then
    raise exception 'forbidden';
  end if;
  return query
  with f as (
    select cc.*
    from catalogue_courses cc
    where cc.institution_id = p_institution
      and (public.can_edit_catalogue(p_institution) or cc.retired_at is null)
      and (q = '' or cc.code ilike '%' || q || '%' or cc.title ilike '%' || q || '%')
      and (p_department is null or exists (select 1 from catalogue_course_departments d
                                           where d.catalogue_id = cc.id and d.department_id = p_department))
      and (p_level is null or cc.level = p_level)
      and (p_semester is null or cc.semester_no = p_semester)
      and (not p_mine or exists (select 1 from courses co join enrollments e on e.course_id = co.id
                                 where co.catalogue_id = cc.id
                                   and co.semester_id = public.catalogue_semester(p_institution, cc.semester_no)
                                   and e.user_id = auth.uid() and e.role in ('teacher', 'ta')))
  ), page as (
    select f.*, count(*) over () as total from f
    order by (q <> '' and upper(f.code) = upper(q)) desc, f.code
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 200)
  )
  select pg.id, pg.code, pg.title, pg.level, pg.semester_no, pg.credits,
    coalesce((select string_agg(d.name, ', ' order by d.name) from catalogue_course_departments cd
              join departments d on d.id = cd.department_id where cd.catalogue_id = pg.id), ''),
    coalesce((select array_agg(cd.department_id) from catalogue_course_departments cd where cd.catalogue_id = pg.id), '{}'),
    pg.retired_at is not null,
    o.id,
    coalesce((select string_agg(p.full_name, ', ' order by p.full_name) from enrollments e
              join profiles p on p.id = e.user_id where e.course_id = o.id and e.role in ('teacher', 'ta')), ''),
    exists (select 1 from enrollments e where e.course_id = o.id and e.user_id = auth.uid() and e.role in ('teacher', 'ta')),
    (select count(*)::int from enrollments e where e.course_id = o.id and e.role = 'student'),
    public.can_edit_catalogue_entry(pg.id),
    pg.source,
    pg.total
  from page pg
  left join lateral (select co.id from courses co
                     where co.catalogue_id = pg.id and co.semester_id = public.catalogue_semester(p_institution, pg.semester_no)
                     order by co.created_at limit 1) o on true
  order by (q <> '' and upper(pg.code) = upper(q)) desc, pg.code;
end;
$$;

revoke execute on function public.catalogue_search(uuid, text, uuid, int, int, boolean, int, int) from public, anon;
grant execute on function public.catalogue_search(uuid, text, uuid, int, int, boolean, int, int) to authenticated;
revoke execute on function public.title_case(text), public.form_b_rows(text),
  public.form_b_department(uuid, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.form_b_read(text) from public, anon, authenticated;
revoke execute on function public.form_b_apply(text, text) from public, anon;
grant execute on function public.form_b_apply(text, text) to authenticated;
