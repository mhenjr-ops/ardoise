-- A Form B is one semester's registration.
--
-- The form names its semester ("First Semester", "Semestre 2"…); its courses are registered
-- for that semester only, and only that semester's earlier registration is replaced. A form
-- that names no semester counts for the current one. A form printed with both semesters is
-- cut at the second semester's heading and only the current semester's part is used.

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
    -- Both semesters on one form: each part runs from its heading to the other's (or the end);
    -- keep the current semester's part.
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

  return jsonb_build_object(
    'roster_id', r.id,
    'institution_id', r.institution_id,
    'matricule', r.matricule,
    'matricule_ok', position(upper(regexp_replace(r.matricule, '[[:space:]./_-]', '', 'g')) in flat) > 0,
    'academic_year_id', yr.id,
    'academic_year', yr.label,
    'years_seen', to_jsonb(years),
    'year_ok', case when cardinality(years) = 0 or want is null then null else want = any (years) end,
    'semester_id', target,
    'semester', (select label from semesters where id = target),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object(
               'catalogue_id', x.id, 'code', x.code, 'title', x.title, 'credits', x.credits,
               'semester_id', target, 'semester', (select label from semesters where id = target),
               'course_id', x.course_id,
               'status', case when x.course_id is null then 'waiting'
                              when exists (select 1 from enrollments e where e.course_id = x.course_id and e.user_id = me) then 'in'
                              else 'joins' end)
             order by x.code)
      from (
        select cc.id, cc.code, cc.title, cc.credits,
               (select co.id from courses co where co.institution_id = r.institution_id and co.semester_id = target
                  and (co.catalogue_id = cc.id or upper(co.code) = cc.code) order by co.created_at limit 1) as course_id
        from catalogue_courses cc
        where cc.institution_id = r.institution_id and cc.code = any (found_codes)
      ) x), '[]'::jsonb),
    'other_semester', to_jsonb(array(select c from unnest(other) c
                                     where exists (select 1 from catalogue_courses cc where cc.institution_id = r.institution_id and cc.code = c)
                                     order by c)),
    'unknown', to_jsonb(array(select c from unnest(cand) c where not (c = any (found_codes)) order by c limit 30))
  );
end;
$$;

-- Registers the student's courses for the form's semester.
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
  open_ids uuid[];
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
  if jsonb_array_length(x -> 'courses') = 0 then
    raise exception 'form_b_no_courses';
  end if;
  if exists (select 1 from form_b_uploads f where f.institution_id = inst and f.sha256 = sha and f.student_id <> me) then
    raise exception 'form_b_used';
  end if;

  -- The form is the semester's registration: it replaces that semester's, and only that.
  delete from roster_courses rc where rc.roster_id = roster and rc.semester_id = sem;
  insert into roster_courses (roster_id, institution_id, course_code, semester_id)
  select roster, inst, c ->> 'code', sem from jsonb_array_elements(x -> 'courses') c
  on conflict do nothing;

  open_ids := array(select (c ->> 'course_id')::uuid from jsonb_array_elements(x -> 'courses') c where c ->> 'course_id' is not null);
  insert into enrollments (institution_id, course_id, user_id, role)
  select inst, id, me, 'student' from unnest(open_ids) id
  on conflict (course_id, user_id) do update set added_by = null
    where enrollments.role = 'student' and enrollments.added_by is not null;
  get diagnostics joined = row_count;

  delete from enrollments e using courses c
  where e.course_id = c.id and e.user_id = me and e.role = 'student' and e.added_by = 'auto'
    and c.semester_id = sem and not (c.id = any (open_ids));
  get diagnostics removed = row_count;
  waiting := (select count(*) from jsonb_array_elements(x -> 'courses') c where c ->> 'course_id' is null);

  insert into form_b_uploads (institution_id, student_id, academic_year_id, sha256, codes)
  values (inst, me, yr, sha, array(select c ->> 'code' from jsonb_array_elements(x -> 'courses') c))
  on conflict (institution_id, sha256) do update set codes = excluded.codes, academic_year_id = excluded.academic_year_id, updated_at = now()
    where form_b_uploads.student_id = me;

  return jsonb_build_object('registered', jsonb_array_length(x -> 'courses'), 'joined', joined,
                            'waiting', waiting, 'removed', removed, 'semester', x ->> 'semester');
end;
$$;

revoke execute on function public.form_b_read(text) from public, anon, authenticated;
revoke execute on function public.form_b_apply(text, text) from public, anon;
grant execute on function public.form_b_apply(text, text) to authenticated;
