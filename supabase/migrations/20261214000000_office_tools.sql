-- Office tools for heads of department, deans and the registrar.
--
-- 1. Marks: a lecturer submits a course's marks, the head of department (or the registrar)
--    approves or returns them, and approved marks are locked (resit marks stay open). The
--    registrar sets a marks deadline per semester and can reopen a course.
-- 2. Results: deans and heads read the deliberations of the programmes they oversee.
--    Deliberations get a second (resit) session.
-- 3. Registration: an add/drop period per semester, a status per student placement
--    (suspended, withdrawn… students stop joining courses), and the registration board.
-- 4. End of year: students move up a level from their published results.
-- 5. Department: assigning lecturers, workload, students at risk, notices; heads edit
--    only their own department's part of the catalogue.
-- 6. Exam timetable: exam slots on the calendar, invigilators, clashes.

-- Catalogue: imports and retired entries are the office's; heads and deans edit entry by entry.
create or replace function public.can_edit_catalogue(inst uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or public.has_inst_role(inst, array['admin', 'registrar'])
$$;

-- The search says which entries the reader may edit.
drop function public.catalogue_search(uuid, text, uuid, int, int, boolean, int, int);
create function public.catalogue_search(
  p_institution uuid, p_query text default '', p_department uuid default null,
  p_level int default null, p_semester int default null, p_mine boolean default false,
  p_offset int default 0, p_limit int default 50
) returns table (
  id uuid, code text, title text, level smallint, semester_no smallint, credits numeric,
  departments text, department_ids uuid[], retired boolean, course_id uuid, teachers text, teaching boolean, students int,
  editable boolean, total bigint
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

-- 0. Shared ---------------------------------------------------------------------------------

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'announcement', 'assignment', 'grade', 'submission', 'message', 'discussion', 'results', 'attendance', 'teaching',
  'marks_submitted', 'marks_approved', 'marks_returned', 'marks_due', 'notice', 'exam'));

alter table public.push_mutes drop constraint push_mutes_kind_check;
alter table public.push_mutes add constraint push_mutes_kind_check check (kind in (
  'announcement', 'assignment', 'grade', 'submission', 'message', 'discussion', 'results', 'attendance', 'teaching',
  'marks_submitted', 'marks_approved', 'marks_returned', 'marks_due', 'notice', 'exam'));

alter table public.semesters
  add column marks_deadline date,
  add column registration_opens date,
  add column registration_closes date;

-- Oversees a course or a programme: the registrar and admins, or the course's head of
-- department or dean.
create or replace function public.oversees_programme(p_programme uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from programmes p
    where p.id = p_programme
      and (public.has_inst_role(p.institution_id, array['admin', 'registrar']) or public.manages_department(p.department_id))
  )
$$;

create or replace function public.notify(p_users uuid[], p_institution uuid, p_course uuid, p_kind text, p_data jsonb, p_link text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (institution_id, user_id, course_id, kind, data, link)
  select p_institution, u, p_course, p_kind, p_data, p_link
  from unnest(p_users) u
  where u is not null and u is distinct from auth.uid()
$$;

create or replace function public.course_teachers(p_course uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(e.user_id), '{}') from enrollments e where e.course_id = p_course and e.role in ('teacher', 'ta')
$$;

-- Who reviews a course's marks: its department's head (else the faculty's dean, else the
-- registrar).
create or replace function public.course_reviewers(p_course uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  with c as (select c.institution_id, c.department_id, d.faculty_id from courses c left join departments d on d.id = c.department_id where c.id = p_course),
  h as (select m.user_id from memberships m, c where m.institution_id = c.institution_id and m.role = 'hod' and m.department_id = c.department_id),
  dn as (select m.user_id from memberships m, c where m.institution_id = c.institution_id and m.role = 'dean' and m.faculty_id = c.faculty_id),
  r as (select m.user_id from memberships m, c where m.institution_id = c.institution_id and m.role = 'registrar')
  select coalesce(
    (select array_agg(user_id) from h),
    (select array_agg(user_id) from dn),
    (select array_agg(user_id) from r),
    '{}')
$$;

-- 1. Marks ---------------------------------------------------------------------------------

create table public.course_marks (
  course_id       uuid primary key references public.courses (id) on delete cascade,
  institution_id  uuid not null references public.institutions (id) on delete cascade,
  status          text not null check (status in ('submitted', 'approved', 'returned')),
  submitted_by    uuid references public.profiles (id) on delete set null,
  submitted_at    timestamptz,
  reviewed_by     uuid references public.profiles (id) on delete set null,
  reviewed_at     timestamptz,
  note            text check (note is null or length(note) <= 1000),
  updated_at      timestamptz not null default now()
);
alter table public.course_marks enable row level security;
create policy course_marks_select on public.course_marks for select to authenticated
  using (public.is_course_staff(course_id) or public.can_oversee_course(course_id));
create policy two_step on public.course_marks as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
grant select on public.course_marks to authenticated;

create or replace function public.marks_locked(p_course uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from course_marks where course_id = p_course and status = 'approved')
$$;

-- Approved marks can't change, except resit marks and by the registrar.
create or replace function public.tg_marks_lock_grades()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  cid uuid := coalesce(new.course_id, old.course_id);
  comp text;
begin
  if auth.uid() is null or not public.marks_locked(cid) then
    return coalesce(new, old);
  end if;
  select component into comp from assignments where id = coalesce(new.assignment_id, old.assignment_id);
  if comp = 'resit' or public.has_inst_role((select institution_id from courses where id = cid), array['admin', 'registrar']) then
    return coalesce(new, old);
  end if;
  raise exception 'marks_locked';
end;
$$;
create trigger marks_lock before insert or update or delete on public.grades
  for each row execute function public.tg_marks_lock_grades();

create or replace function public.tg_marks_lock_assignments()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  cid uuid := coalesce(new.course_id, old.course_id);
begin
  if auth.uid() is null or not public.marks_locked(cid)
     or coalesce(new.component, old.component) = 'resit'
     or public.has_inst_role((select institution_id from courses where id = cid), array['admin', 'registrar']) then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.points_possible is not distinct from old.points_possible
     and new.component is not distinct from old.component and new.weight is not distinct from old.weight
     and new.published is not distinct from old.published then
    return new;
  end if;
  if tg_op = 'INSERT' and not new.published then
    return new;
  end if;
  raise exception 'marks_locked';
end;
$$;
create trigger marks_lock before insert or update or delete on public.assignments
  for each row execute function public.tg_marks_lock_assignments();

create or replace function public.submit_course_marks(p_course uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  c record;
begin
  select id, institution_id, code, title into c from courses where id = p_course;
  if c.id is null or not public.is_course_staff(p_course) then
    raise exception 'forbidden';
  end if;
  if public.marks_locked(p_course) then
    raise exception 'marks_locked';
  end if;
  insert into course_marks (course_id, institution_id, status, submitted_by, submitted_at, note, updated_at)
  values (p_course, c.institution_id, 'submitted', auth.uid(), now(), nullif(left(trim(coalesce(p_note, '')), 1000), ''), now())
  on conflict (course_id) do update set status = 'submitted', submitted_by = auth.uid(), submitted_at = now(),
    reviewed_by = null, reviewed_at = null, note = excluded.note, updated_at = now();
  perform public.notify(public.course_reviewers(p_course), c.institution_id, p_course, 'marks_submitted',
    jsonb_build_object('course', c.code, 'title', c.title, 'teacher', (select full_name from profiles where id = auth.uid())),
    '/admin/marks');
end;
$$;

create or replace function public.review_course_marks(p_course uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  c record;
  st text;
begin
  select id, institution_id, code, title, department_id into c from courses where id = p_course;
  if c.id is null or not (public.manages_department(c.department_id)
                          or public.has_inst_role(c.institution_id, array['admin', 'registrar'])) then
    raise exception 'forbidden';
  end if;
  select status into st from course_marks where course_id = p_course;
  if st is distinct from 'submitted' then
    raise exception 'invalid';
  end if;
  if not p_approve and nullif(trim(coalesce(p_note, '')), '') is null then
    raise exception 'note_required';
  end if;
  update course_marks set status = case when p_approve then 'approved' else 'returned' end,
    reviewed_by = auth.uid(), reviewed_at = now(), note = nullif(left(trim(coalesce(p_note, '')), 1000), ''), updated_at = now()
  where course_id = p_course;
  perform public.notify(public.course_teachers(p_course), c.institution_id, p_course,
    case when p_approve then 'marks_approved' else 'marks_returned' end,
    jsonb_build_object('course', c.code, 'title', c.title, 'note', coalesce(p_note, '')),
    '/courses/' || p_course || '/grades');
end;
$$;

-- The registrar reopens approved marks (a correction after approval).
create or replace function public.reopen_course_marks(p_course uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  c record;
begin
  select id, institution_id, code, title into c from courses where id = p_course;
  if c.id is null or not public.has_inst_role(c.institution_id, array['admin', 'registrar']) then
    raise exception 'forbidden';
  end if;
  if nullif(trim(coalesce(p_note, '')), '') is null then
    raise exception 'note_required';
  end if;
  update course_marks set status = 'returned', reviewed_by = auth.uid(), reviewed_at = now(),
    note = left(trim(p_note), 1000), updated_at = now()
  where course_id = p_course and status = 'approved';
  if not found then
    raise exception 'invalid';
  end if;
  perform public.notify(public.course_teachers(p_course), c.institution_id, p_course, 'marks_returned',
    jsonb_build_object('course', c.code, 'title', c.title, 'note', p_note), '/courses/' || p_course || '/grades');
end;
$$;

-- A reminder to the course's lecturers that marks are due.
create or replace function public.remind_course_marks(p_course uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  c record;
  due date;
  people uuid[];
begin
  select co.id, co.institution_id, co.code, co.title, co.department_id, s.marks_deadline into c
  from courses co left join semesters s on s.id = co.semester_id where co.id = p_course;
  if c.id is null or not (public.manages_department(c.department_id)
                          or public.has_inst_role(c.institution_id, array['admin', 'registrar'])) then
    raise exception 'forbidden';
  end if;
  people := public.course_teachers(p_course);
  perform public.notify(people, c.institution_id, p_course, 'marks_due',
    jsonb_build_object('course', c.code, 'title', c.title, 'deadline', coalesce(to_char(c.marks_deadline, 'DD/MM/YYYY'), '')),
    '/courses/' || p_course || '/grades');
  return coalesce(array_length(people, 1), 0);
end;
$$;

-- Matricules of a course's students, for its mark sheet.
create or replace function public.course_matricules(p_course uuid)
returns table (user_id uuid, matricule text) language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_course_staff(p_course) or public.can_oversee_course(p_course)) then
    raise exception 'forbidden';
  end if;
  return query
  select e.user_id, s.matricule from enrollments e
  join courses c on c.id = e.course_id
  join student_roster s on s.institution_id = c.institution_id and s.claimed_by = e.user_id
  where e.course_id = p_course and e.role = 'student';
end;
$$;

create or replace function public.set_semester_dates(p_semester uuid, p_marks_deadline date, p_registration_opens date, p_registration_closes date)
returns void language plpgsql security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from semesters where id = p_semester);
begin
  if inst is null or not public.has_inst_role(inst, array['admin', 'registrar']) then
    raise exception 'forbidden';
  end if;
  if p_registration_opens is not null and p_registration_closes is not null and p_registration_closes < p_registration_opens then
    raise exception 'invalid';
  end if;
  update semesters set marks_deadline = p_marks_deadline, registration_opens = p_registration_opens,
    registration_closes = p_registration_closes
  where id = p_semester;
end;
$$;

-- Every course of a semester with how far its marks are: students, marks entered, status.
create or replace function public.marks_board(p_institution uuid, p_semester uuid, p_department uuid default null)
returns table (
  course_id uuid, code text, title text, department_id uuid, department text, teachers text,
  students int, ca_done int, exam_done int, has_exam boolean, status text, submitted_at timestamptz,
  reviewed_at timestamptz, reviewer text, note text, late boolean
) language plpgsql stable security definer set search_path = public as $$
declare
  office boolean := public.has_inst_role(p_institution, array['admin', 'registrar']);
  deadline date := (select marks_deadline from semesters where id = p_semester and institution_id = p_institution);
begin
  if not (office or exists (select 1 from memberships m where m.institution_id = p_institution and m.user_id = auth.uid()
                                                       and m.role in ('dean', 'hod', 'owner'))) then
    raise exception 'forbidden';
  end if;
  return query
  select c.id, c.code, c.title, c.department_id, d.name,
    coalesce((select string_agg(p.full_name, ', ' order by p.full_name) from enrollments e join profiles p on p.id = e.user_id
              where e.course_id = c.id and e.role in ('teacher', 'ta')), ''),
    (select count(*)::int from enrollments e where e.course_id = c.id and e.role = 'student'),
    (select count(distinct g.student_id)::int from grades g join assignments a on a.id = g.assignment_id
     join enrollments e on e.course_id = c.id and e.user_id = g.student_id and e.role = 'student'
     where a.course_id = c.id and a.published and a.component in ('cc', 'tp', 'other') and g.score is not null),
    (select count(distinct g.student_id)::int from grades g join assignments a on a.id = g.assignment_id
     join enrollments e on e.course_id = c.id and e.user_id = g.student_id and e.role = 'student'
     where a.course_id = c.id and a.published and a.component = 'exam' and g.score is not null),
    exists (select 1 from assignments a where a.course_id = c.id and a.published and a.component = 'exam'),
    coalesce(cm.status, 'open'), cm.submitted_at, cm.reviewed_at,
    (select full_name from profiles where id = cm.reviewed_by), cm.note,
    deadline is not null and current_date > deadline and coalesce(cm.status, 'open') in ('open', 'returned')
  from courses c
  left join departments d on d.id = c.department_id
  left join course_marks cm on cm.course_id = c.id
  where c.institution_id = p_institution and c.semester_id = p_semester
    and (p_department is null or c.department_id = p_department)
    and (office or public.manages_department(c.department_id))
  order by d.name nulls last, c.code;
end;
$$;

-- 2. Results: oversight and the resit session ----------------------------------------------

drop policy deliberations_select on public.deliberations;
create policy deliberations_select on public.deliberations for select to authenticated
  using (
    public.has_inst_role(institution_id, array['admin', 'registrar'])
    or public.oversees_programme(programme_id)
    or (status = 'published' and exists (
      select 1 from public.deliberation_results r where r.deliberation_id = deliberations.id and r.student_id = auth.uid()
    ))
  );
create or replace function public.deliberation_overseen(p_deliberation uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from deliberations d where d.id = p_deliberation and public.oversees_programme(d.programme_id))
$$;
drop policy deliberation_results_select on public.deliberation_results;
create policy deliberation_results_select on public.deliberation_results for select to authenticated
  using (
    public.has_inst_role(institution_id, array['admin', 'registrar'])
    or public.deliberation_overseen(deliberation_id)
    or (student_id = auth.uid() and public.deliberation_published(deliberation_id))
  );

-- Session 1 is the main examination; session 2 the resit, once session 1 is published.
alter table public.deliberations add column session smallint not null default 1 check (session in (1, 2));
alter table public.deliberations drop constraint deliberations_programme_id_semester_id_level_key;
alter table public.deliberations add constraint deliberations_session_key unique (programme_id, semester_id, level, session);

create or replace function public.tg_deliberation_session()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.session = 2 and not exists (
    select 1 from deliberations d where d.programme_id = new.programme_id and d.semester_id = new.semester_id
      and d.level = new.level and d.session = 1 and d.status = 'published') then
    raise exception 'first_session_not_published';
  end if;
  return new;
end;
$$;
create trigger deliberation_session before insert on public.deliberations
  for each row execute function public.tg_deliberation_session();

-- The highest mark (/20) a course passed at the resit can get; null for no cap (UBa: C = 10/20).
alter table public.grading_policies add column resit_cap numeric(4, 2) check (resit_cap is null or resit_cap between 0 and 20);

-- 3. Registration --------------------------------------------------------------------------

alter table public.programme_enrollments
  add column status text not null default 'active' check (status in ('active', 'suspended', 'withdrawn', 'deferred', 'graduated')),
  add column status_note text check (status_note is null or length(status_note) <= 500),
  add column status_changed_at timestamptz;

-- Only students whose placement is active join courses automatically.
create or replace function public.auto_enrol_course(p_course uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  c record;
  n int;
begin
  select co.id, co.institution_id, co.semester_id, cc.level, cc.semester_no, s.academic_year_id,
         public.semester_no(co.semester_id) as sem_no, cc.id as cat
    into c
  from courses co
  join catalogue_courses cc on cc.id = co.catalogue_id
  join semesters s on s.id = co.semester_id
  where co.id = p_course and cc.retired_at is null;
  if c.id is null or c.level is null or (c.semester_no is not null and c.semester_no <> c.sem_no) then
    return 0;
  end if;
  insert into enrollments (institution_id, course_id, user_id, role, added_by)
  select distinct c.institution_id, c.id, pe.student_id, 'student', 'auto'
  from programme_enrollments pe
  join programmes p on p.id = pe.programme_id
  join catalogue_course_departments cd on cd.catalogue_id = c.cat and cd.department_id = p.department_id
  where pe.institution_id = c.institution_id
    and pe.academic_year_id = c.academic_year_id
    and pe.status = 'active'
    and public.level_year(pe.level) = c.level
    and not exists (select 1 from roster_courses rc join student_roster sr on sr.id = rc.roster_id
                    where sr.claimed_by = pe.student_id and sr.institution_id = c.institution_id
                      and rc.semester_id = c.semester_id)
    and not exists (select 1 from course_opt_outs o where o.course_id = c.id and o.user_id = pe.student_id)
  on conflict (course_id, user_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The add/drop period of the semester a course or a registration belongs to.
create or replace function public.registration_open(p_semester uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (registration_opens is null or current_date >= registration_opens)
                      and (registration_closes is null or current_date <= registration_closes)
                   from semesters where id = p_semester), true)
$$;

-- The student's placement this year must be active to register or drop.
create or replace function public.student_active(p_student uuid, p_semester uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from programme_enrollments pe join semesters s on s.academic_year_id = pe.academic_year_id
    where pe.student_id = p_student and s.id = p_semester and pe.status <> 'active')
$$;

create or replace function public.drop_course(p_course uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.mfa_ok() then
    raise exception 'forbidden';
  end if;
  if not public.registration_open((select semester_id from courses where id = p_course)) then
    raise exception 'registration_closed';
  end if;
  delete from enrollments
  where course_id = p_course and user_id = auth.uid() and role = 'student' and added_by = 'auto';
  if not found then
    raise exception 'forbidden';
  end if;
  insert into course_opt_outs (course_id, user_id) values (p_course, auth.uid()) on conflict do nothing;
end;
$$;

-- Form B within the add/drop period, and only for an active student.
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

create or replace function public.set_student_status(p_enrollment uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from programme_enrollments where id = p_enrollment);
begin
  if inst is null or not public.has_inst_role(inst, array['admin', 'registrar']) then
    raise exception 'forbidden';
  end if;
  if p_status not in ('active', 'suspended', 'withdrawn', 'deferred', 'graduated') then
    raise exception 'invalid';
  end if;
  update programme_enrollments set status = p_status, status_note = nullif(left(trim(coalesce(p_note, '')), 500), ''),
    status_changed_at = now()
  where id = p_enrollment;
end;
$$;

-- Each programme and level: students placed, registered, without courses, credits.
create or replace function public.registration_board(p_institution uuid, p_semester uuid)
returns table (
  programme_id uuid, programme text, department text, level text, placed int, inactive int,
  with_form_b int, registered int, no_courses int, avg_courses numeric, avg_credits numeric
) language plpgsql stable security definer set search_path = public as $$
declare
  yr uuid := (select academic_year_id from semesters where id = p_semester and institution_id = p_institution);
  office boolean := public.has_inst_role(p_institution, array['admin', 'registrar']);
begin
  if yr is null then
    raise exception 'invalid';
  end if;
  if not (office or exists (select 1 from memberships m where m.institution_id = p_institution and m.user_id = auth.uid()
                                                       and m.role in ('dean', 'hod', 'owner'))) then
    raise exception 'forbidden';
  end if;
  return query
  with st as (
    select pe.programme_id, pe.level, pe.student_id, pe.status,
      (select count(*) from enrollments e join courses c on c.id = e.course_id
       where e.user_id = pe.student_id and e.role = 'student' and c.semester_id = p_semester) as courses,
      (select coalesce(sum(cc.credits), 0) from enrollments e join courses c on c.id = e.course_id
       left join catalogue_courses cc on cc.id = c.catalogue_id
       where e.user_id = pe.student_id and e.role = 'student' and c.semester_id = p_semester) as credits,
      exists (select 1 from roster_courses rc join student_roster sr on sr.id = rc.roster_id
              where sr.claimed_by = pe.student_id and sr.institution_id = p_institution and rc.semester_id = p_semester) as registered,
      exists (select 1 from form_b_uploads f where f.student_id = pe.student_id and f.institution_id = p_institution
              and f.academic_year_id = yr) as form_b
    from programme_enrollments pe
    where pe.institution_id = p_institution and pe.academic_year_id = yr
  )
  select p.id, p.name, d.name, st.level,
    count(*) filter (where st.status = 'active')::int,
    count(*) filter (where st.status <> 'active')::int,
    count(*) filter (where st.status = 'active' and st.form_b)::int,
    count(*) filter (where st.status = 'active' and st.registered)::int,
    count(*) filter (where st.status = 'active' and st.courses = 0)::int,
    round(avg(st.courses) filter (where st.status = 'active'), 1),
    round(avg(st.credits) filter (where st.status = 'active'), 1)
  from st
  join programmes p on p.id = st.programme_id
  left join departments d on d.id = p.department_id
  where office or public.manages_department(p.department_id)
  group by p.id, p.name, d.name, st.level
  order by d.name nulls last, p.name, st.level;
end;
$$;

-- The students of one programme and level, for the registration board.
create or replace function public.registration_students(p_semester uuid, p_programme uuid, p_level text)
returns table (
  enrollment_id uuid, student_id uuid, full_name text, matricule text, status text, status_note text,
  courses int, credits numeric, registered boolean, form_b_at timestamptz
) language plpgsql stable security definer set search_path = public as $$
declare
  yr uuid := (select academic_year_id from semesters where id = p_semester);
  inst uuid := (select institution_id from programmes where id = p_programme);
begin
  if not public.oversees_programme(p_programme) then
    raise exception 'forbidden';
  end if;
  return query
  select pe.id, pe.student_id, p.full_name,
    (select sr.matricule from student_roster sr where sr.claimed_by = pe.student_id and sr.institution_id = inst limit 1),
    pe.status, pe.status_note,
    (select count(*)::int from enrollments e join courses c on c.id = e.course_id
     where e.user_id = pe.student_id and e.role = 'student' and c.semester_id = p_semester),
    (select coalesce(sum(cc.credits), 0) from enrollments e join courses c on c.id = e.course_id
     left join catalogue_courses cc on cc.id = c.catalogue_id
     where e.user_id = pe.student_id and e.role = 'student' and c.semester_id = p_semester),
    exists (select 1 from roster_courses rc join student_roster sr on sr.id = rc.roster_id
            where sr.claimed_by = pe.student_id and sr.institution_id = inst and rc.semester_id = p_semester),
    (select max(f.updated_at) from form_b_uploads f where f.student_id = pe.student_id and f.institution_id = inst and f.academic_year_id = yr)
  from programme_enrollments pe
  join profiles p on p.id = pe.student_id
  where pe.programme_id = p_programme and pe.academic_year_id = yr and pe.level = p_level
  order by p.full_name;
end;
$$;

-- 4. End of year ---------------------------------------------------------------------------

-- The level after this one, written the same way: L1 → L2, Year 1 → Year 2, 200 → 300, M1 → M2.
create or replace function public.next_level(p text)
returns text language sql immutable set search_path = public as $$
  select case
    when p ~ '[2-9]00\s*$' then regexp_replace(p, '([2-9])00(\s*)$', '') || ((substring(p from '([2-9])00\s*$')::int + 1) * 100)::text
    when p ~ '[0-9]+\s*$' then regexp_replace(p, '([0-9]+)(\s*)$', '') || ((substring(p from '([0-9]+)\s*$')::int + 1))::text
    else p
  end
$$;

-- What each student's year comes to: admitted in every semester's final deliberation → next
-- level (or graduated in the final year); otherwise the same level again.
create or replace function public.promotion_preview(p_programme uuid, p_level text, p_from_year uuid, p_final boolean default false)
returns table (enrollment_id uuid, student_id uuid, full_name text, status text, semesters int, admitted int,
               outcome text, next_level text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.oversees_programme(p_programme) then
    raise exception 'forbidden';
  end if;
  return query
  with fin as (
    -- The final published deliberation of each semester (the resit if there is one).
    select distinct on (d.semester_id) d.id, d.semester_id
    from deliberations d join semesters s on s.id = d.semester_id
    where d.programme_id = p_programme and d.level = p_level and s.academic_year_id = p_from_year and d.status = 'published'
    order by d.semester_id, d.session desc
  ), res as (
    select r.student_id, count(*)::int as sems,
      count(*) filter (where r.decision in ('admitted', 'admitted_compensation'))::int as ok
    from fin join deliberation_results r on r.deliberation_id = fin.id
    group by r.student_id
  ), nsem as (select count(*)::int as n from fin)
  select pe.id, pe.student_id, p.full_name, pe.status, coalesce(res.sems, 0), coalesce(res.ok, 0),
    case
      when pe.status <> 'active' then 'skip'
      when (select n from nsem) = 0 or res.student_id is null then 'no_results'
      when res.ok = (select n from nsem) and res.sems = (select n from nsem) then case when p_final then 'graduate' else 'promote' end
      else 'repeat'
    end,
    case
      when res.ok = (select n from nsem) and res.sems = (select n from nsem) and not p_final then public.next_level(p_level)
      else p_level
    end
  from programme_enrollments pe
  join profiles p on p.id = pe.student_id
  left join res on res.student_id = pe.student_id
  where pe.programme_id = p_programme and pe.academic_year_id = p_from_year and pe.level = p_level
  order by p.full_name;
end;
$$;

-- Places the students in the new year (promoted, repeating) or marks them graduated.
create or replace function public.promote_students(p_programme uuid, p_level text, p_from_year uuid, p_to_year uuid, p_final boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from programmes where id = p_programme);
  r record;
  promoted int := 0;
  repeating int := 0;
  graduated int := 0;
  skipped int := 0;
begin
  if inst is null or not public.has_inst_role(inst, array['admin', 'registrar']) then
    raise exception 'forbidden';
  end if;
  if p_from_year = p_to_year or not exists (select 1 from academic_years where id = p_to_year and institution_id = inst) then
    raise exception 'invalid';
  end if;
  for r in select * from public.promotion_preview(p_programme, p_level, p_from_year, p_final) loop
    if r.outcome in ('skip', 'no_results') then
      skipped := skipped + 1;
    elsif r.outcome = 'graduate' then
      update programme_enrollments set status = 'graduated', status_changed_at = now() where id = r.enrollment_id;
      graduated := graduated + 1;
    else
      insert into programme_enrollments (institution_id, programme_id, academic_year_id, level, student_id)
      values (inst, p_programme, p_to_year, r.next_level, r.student_id)
      on conflict (programme_id, academic_year_id, student_id) do nothing;
      if found then
        if r.outcome = 'promote' then promoted := promoted + 1; else repeating := repeating + 1; end if;
      else
        skipped := skipped + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('promoted', promoted, 'repeating', repeating, 'graduated', graduated, 'skipped', skipped);
end;
$$;

-- 5. Department ----------------------------------------------------------------------------

-- A head (or dean, or the registrar) puts a lecturer on a course of their department, or
-- takes one off.
create or replace function public.assign_course_teacher(p_course uuid, p_user uuid, p_assign boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  c record;
begin
  select id, institution_id, code, title, department_id into c from courses where id = p_course;
  if c.id is null or not (public.manages_department(c.department_id)
                          or public.has_inst_role(c.institution_id, array['admin', 'registrar'])) then
    raise exception 'forbidden';
  end if;
  if not exists (select 1 from memberships m where m.institution_id = c.institution_id and m.user_id = p_user
                 and m.role in ('teacher', 'hod', 'dean', 'admin', 'registrar', 'owner')) then
    raise exception 'invalid';
  end if;
  if p_assign then
    insert into enrollments (institution_id, course_id, user_id, role)
    values (c.institution_id, p_course, p_user, 'teacher')
    on conflict (course_id, user_id) do update set role = 'teacher', added_by = null;
    perform public.notify(array[p_user], c.institution_id, p_course, 'teaching',
      jsonb_build_object('course', c.code, 'title', c.title, 'teacher', (select full_name from profiles where id = p_user)),
      '/courses/' || p_course);
  else
    delete from enrollments where course_id = p_course and user_id = p_user and role in ('teacher', 'ta');
  end if;
end;
$$;

-- A head opens a catalogue course for the semester (it then takes its students on its own).
create or replace function public.open_department_course(p_catalogue uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from catalogue_courses where id = p_catalogue);
begin
  if inst is null or not (public.has_inst_role(inst, array['admin', 'registrar'])
     or exists (select 1 from catalogue_course_departments cd where cd.catalogue_id = p_catalogue
                and public.manages_department(cd.department_id))) then
    raise exception 'forbidden';
  end if;
  return public.open_catalogue_course(p_catalogue);
end;
$$;

-- Lecturers of a department (and those teaching its courses) with their semester's load.
create or replace function public.department_workload(p_department uuid, p_semester uuid)
returns table (user_id uuid, full_name text, role text, in_department boolean, courses int, credits numeric, students int, course_list text)
language plpgsql stable security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from departments where id = p_department);
begin
  if inst is null or not (public.manages_department(p_department) or public.has_inst_role(inst, array['admin', 'registrar'])) then
    raise exception 'forbidden';
  end if;
  return query
  with people as (
    select m.user_id, m.role, true as in_dep from memberships m
    where m.institution_id = inst and m.department_id = p_department and m.role in ('teacher', 'hod')
    union
    select e.user_id, 'teacher', false from enrollments e join courses c on c.id = e.course_id
    where c.department_id = p_department and c.semester_id = p_semester and e.role in ('teacher', 'ta')
  ), pp as (
    select distinct on (people.user_id) people.user_id, people.role, people.in_dep
    from people order by people.user_id, people.in_dep desc
  )
  select pp.user_id, p.full_name, pp.role, pp.in_dep,
    (select count(*)::int from enrollments e join courses c on c.id = e.course_id
     where e.user_id = pp.user_id and e.role in ('teacher', 'ta') and c.semester_id = p_semester),
    (select coalesce(sum(cc.credits), 0) from enrollments e join courses c on c.id = e.course_id
     left join catalogue_courses cc on cc.id = c.catalogue_id
     where e.user_id = pp.user_id and e.role in ('teacher', 'ta') and c.semester_id = p_semester),
    (select count(distinct s.user_id)::int from enrollments e join courses c on c.id = e.course_id
     join enrollments s on s.course_id = c.id and s.role = 'student'
     where e.user_id = pp.user_id and e.role in ('teacher', 'ta') and c.semester_id = p_semester),
    coalesce((select string_agg(c.code, ', ' order by c.code) from enrollments e join courses c on c.id = e.course_id
              where e.user_id = pp.user_id and e.role in ('teacher', 'ta') and c.semester_id = p_semester), '')
  from pp join profiles p on p.id = pp.user_id
  order by pp.in_dep desc, p.full_name;
end;
$$;

-- Students of a department's courses this semester who need a word: low attendance (under
-- 75 % over at least 3 sessions) or a weak continuous assessment (under half).
create or replace function public.students_at_risk(p_department uuid, p_semester uuid)
returns table (student_id uuid, full_name text, matricule text, course_id uuid, code text, reason text, value numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from departments where id = p_department);
begin
  if inst is null or not (public.manages_department(p_department) or public.has_inst_role(inst, array['admin', 'registrar'])) then
    raise exception 'forbidden';
  end if;
  return query
  with sc as (
    select c.id, c.code from courses c where c.department_id = p_department and c.semester_id = p_semester
  ), att as (
    select ar.student_id, ar.course_id, count(*) as n,
      count(*) filter (where ar.status in ('present', 'late', 'excused')) as ok
    from attendance_records ar join sc on sc.id = ar.course_id
    group by ar.student_id, ar.course_id
  ), ca as (
    select g.student_id, a.course_id,
      sum(g.score) / nullif(sum(a.points_possible), 0) as ratio
    from grades g join assignments a on a.id = g.assignment_id join sc on sc.id = a.course_id
    where a.published and a.component in ('cc', 'tp', 'other') and g.score is not null and a.points_possible > 0
    group by g.student_id, a.course_id
  ), flags as (
    select att.student_id, att.course_id, 'attendance' as reason, round(100.0 * att.ok / att.n, 0) as value
    from att where att.n >= 3 and att.ok::numeric / att.n < 0.75
    union all
    select ca.student_id, ca.course_id, 'continuous_assessment', round(100 * ca.ratio, 0)
    from ca where ca.ratio < 0.5
  )
  select f.student_id, p.full_name,
    (select sr.matricule from student_roster sr where sr.claimed_by = f.student_id and sr.institution_id = inst limit 1),
    f.course_id, sc.code, f.reason, f.value
  from flags f
  join sc on sc.id = f.course_id
  join enrollments e on e.course_id = f.course_id and e.user_id = f.student_id and e.role = 'student'
  join profiles p on p.id = f.student_id
  order by p.full_name, sc.code;
end;
$$;

-- Notices from the office to a group: the whole school, a faculty, a department, a programme
-- or a programme's level; to students, staff or both.
create table public.notices (
  id              uuid primary key default gen_random_uuid(),
  institution_id  uuid not null references public.institutions (id) on delete cascade,
  faculty_id      uuid references public.faculties (id) on delete cascade,
  department_id   uuid references public.departments (id) on delete cascade,
  programme_id    uuid references public.programmes (id) on delete cascade,
  level           text,
  audience        text not null default 'everyone' check (audience in ('students', 'staff', 'everyone')),
  title           text not null check (length(trim(title)) between 1 and 200),
  body            text not null check (length(body) <= 5000),
  author_id       uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index notices_inst_idx on public.notices (institution_id, created_at desc);

-- Who a notice reaches (current academic year placements for students).
create or replace function public.notice_recipients(p_notice uuid)
returns table (user_id uuid) language sql stable security definer set search_path = public as $$
  with n as (select * from notices where id = p_notice),
  yr as (select s.academic_year_id from n, semesters s where s.id = public.current_semester(n.institution_id)),
  deps as (
    select d.id from departments d, n
    where d.institution_id = n.institution_id
      and (n.department_id is null or d.id = n.department_id)
      and (n.faculty_id is null or d.faculty_id = n.faculty_id)
  )
  select distinct pe.student_id from n, programme_enrollments pe
  join programmes pr on pr.id = pe.programme_id
  where n.audience in ('students', 'everyone') and pe.institution_id = n.institution_id and pe.status = 'active'
    and pe.academic_year_id = (select academic_year_id from yr)
    and (n.programme_id is null or pe.programme_id = n.programme_id)
    and (n.level is null or pe.level = n.level)
    and (n.department_id is null and n.faculty_id is null or pr.department_id in (select id from deps))
  union
  select distinct m.user_id from n, memberships m
  where n.audience in ('staff', 'everyone') and m.institution_id = n.institution_id and m.role <> 'student'
    and n.programme_id is null
    and (n.department_id is null and n.faculty_id is null
         or m.department_id in (select id from deps)
         or (n.faculty_id is not null and m.faculty_id = n.faculty_id))
$$;

create or replace function public.notice_visible(p_notice uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from notices n where n.id = p_notice and n.author_id = auth.uid())
      or exists (select 1 from public.notice_recipients(p_notice) r where r.user_id = auth.uid())
      or exists (select 1 from notices n where n.id = p_notice and public.has_inst_role(n.institution_id, array['admin', 'registrar']))
$$;

alter table public.notices enable row level security;
create policy notices_select on public.notices for select to authenticated using (public.notice_visible(id));
create policy two_step on public.notices as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
grant select on public.notices to authenticated;

create or replace function public.post_notice(
  p_institution uuid, p_title text, p_body text, p_audience text,
  p_faculty uuid default null, p_department uuid default null, p_programme uuid default null, p_level text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  nid uuid;
  office boolean := public.has_inst_role(p_institution, array['admin', 'registrar']);
  people uuid[];
begin
  if p_audience not in ('students', 'staff', 'everyone') or nullif(trim(coalesce(p_title, '')), '') is null then
    raise exception 'invalid';
  end if;
  -- Heads post to their department, deans to their faculty; the office anywhere.
  if not office and not (
       (p_department is not null and public.manages_department(p_department))
    or (p_programme is not null and public.oversees_programme(p_programme))
    or (p_faculty is not null and exists (select 1 from memberships m where m.institution_id = p_institution
                                          and m.user_id = auth.uid() and m.role = 'dean' and m.faculty_id = p_faculty))) then
    raise exception 'forbidden';
  end if;
  if p_department is not null and not exists (select 1 from departments where id = p_department and institution_id = p_institution)
     or p_programme is not null and not exists (select 1 from programmes where id = p_programme and institution_id = p_institution)
     or p_faculty is not null and not exists (select 1 from faculties where id = p_faculty and institution_id = p_institution) then
    raise exception 'invalid';
  end if;
  insert into notices (institution_id, faculty_id, department_id, programme_id, level, audience, title, body, author_id)
  values (p_institution, p_faculty, p_department, p_programme, nullif(trim(coalesce(p_level, '')), ''), p_audience,
          left(trim(p_title), 200), left(coalesce(p_body, ''), 5000), auth.uid())
  returning id into nid;
  people := array(select user_id from public.notice_recipients(nid));
  perform public.notify(people, p_institution, null, 'notice',
    jsonb_build_object('title', left(trim(p_title), 200), 'author', (select full_name from profiles where id = auth.uid())),
    '/notices');
  return jsonb_build_object('id', nid, 'recipients', coalesce(array_length(people, 1), 0));
end;
$$;

create or replace function public.delete_notice(p_notice uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from notices n where n.id = p_notice
    and (n.author_id = auth.uid() or public.has_inst_role(n.institution_id, array['admin', 'registrar']));
  if not found then
    raise exception 'forbidden';
  end if;
end;
$$;

-- Heads edit only their department's part of the catalogue; deans their faculty's.
create or replace function public.can_edit_catalogue_entry(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from catalogue_courses cc
    where cc.id = p_id and (
      public.is_platform_admin()
      or public.has_inst_role(cc.institution_id, array['admin', 'registrar'])
      or exists (select 1 from catalogue_course_departments cd where cd.catalogue_id = cc.id and public.manages_department(cd.department_id))
      or (not exists (select 1 from catalogue_course_departments cd where cd.catalogue_id = cc.id)
          and public.has_inst_role(cc.institution_id, array['dean', 'hod']))
    )
  )
$$;

create or replace function public.catalogue_save(
  p_institution uuid, p_id uuid, p_code text, p_title text, p_level int, p_semester int,
  p_credits numeric, p_departments uuid[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  cid uuid := p_id;
  office boolean := public.is_platform_admin() or public.has_inst_role(p_institution, array['admin', 'registrar']);
begin
  if p_id is null and not public.can_add_catalogue(p_institution) then
    raise exception 'forbidden';
  end if;
  if p_id is not null and not public.can_edit_catalogue_entry(p_id) then
    raise exception 'forbidden';
  end if;
  if p_level is not null and p_level not between 1 and 8 or p_semester is not null and p_semester not in (1, 2) then
    raise exception 'invalid';
  end if;
  if exists (select 1 from catalogue_courses where institution_id = p_institution
             and upper(code) = upper(regexp_replace(trim(coalesce(p_code, '')), '\s+', '', 'g'))
             and (p_id is null or id <> p_id)) then
    raise exception 'duplicate_code';
  end if;
  if p_id is null then
    insert into catalogue_courses (institution_id, code, title, level, semester_no, credits, source, created_by)
    values (p_institution, coalesce(p_code, ''), coalesce(p_title, ''), p_level, p_semester, p_credits, 'manual', auth.uid())
    returning id into cid;
  else
    update catalogue_courses set code = coalesce(p_code, ''), title = coalesce(p_title, ''), level = p_level,
      semester_no = p_semester, credits = p_credits
    where id = p_id and institution_id = p_institution;
    if not found then
      raise exception 'not_found';
    end if;
    -- A head or dean changes only the departments they oversee; the others stay.
    delete from catalogue_course_departments
    where catalogue_id = cid and not (department_id = any (coalesce(p_departments, '{}')))
      and (office or public.manages_department(department_id));
  end if;
  insert into catalogue_course_departments (catalogue_id, department_id)
  select cid, d.id from departments d
  where d.institution_id = p_institution and d.id = any (coalesce(p_departments, '{}'))
    and (office or p_id is null or public.manages_department(d.id))
  on conflict do nothing;
  return cid;
end;
$$;

create or replace function public.catalogue_retire(p_id uuid, p_retired boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from catalogue_courses where id = p_id);
begin
  if inst is null or not public.can_edit_catalogue_entry(p_id) then
    raise exception 'forbidden';
  end if;
  update catalogue_courses set retired_at = case when p_retired then coalesce(retired_at, now()) end where id = p_id;
end;
$$;

-- 6. Exam timetable ------------------------------------------------------------------------

create table public.exam_slots (
  id                 uuid primary key default gen_random_uuid(),
  institution_id     uuid not null references public.institutions (id) on delete cascade,
  semester_id        uuid not null references public.semesters (id) on delete cascade,
  course_id          uuid not null references public.courses (id) on delete cascade,
  session            smallint not null default 1 check (session in (1, 2)),
  starts_at          timestamptz not null,
  ends_at            timestamptz not null,
  room               text check (room is null or length(room) <= 120),
  notes              text check (notes is null or length(notes) <= 500),
  calendar_event_id  uuid references public.calendar_events (id) on delete set null,
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (course_id, session)
);
create index exam_slots_semester_idx on public.exam_slots (semester_id, starts_at);

create table public.exam_invigilators (
  slot_id  uuid not null references public.exam_slots (id) on delete cascade,
  user_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (slot_id, user_id)
);

alter table public.exam_slots enable row level security;
alter table public.exam_invigilators enable row level security;
create or replace function public.invigilates(p_slot uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from exam_invigilators i where i.slot_id = p_slot and i.user_id = auth.uid())
$$;
create or replace function public.exam_slot_overseen(p_slot uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from exam_slots s where s.id = p_slot and public.can_oversee_course(s.course_id))
$$;
create policy exam_slots_select on public.exam_slots for select to authenticated
  using (public.is_course_member(course_id) or public.can_oversee_course(course_id) or public.invigilates(id));
create policy exam_invigilators_select on public.exam_invigilators for select to authenticated
  using (user_id = auth.uid() or public.exam_slot_overseen(slot_id));
create policy two_step on public.exam_slots as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
create policy two_step on public.exam_invigilators as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
grant select on public.exam_slots, public.exam_invigilators to authenticated;

-- Plans (or moves) a course's exam, puts it on the course's calendar and tells the invigilators.
-- Invigilators see the exam on their calendar even when they are not in the course.
create or replace function public.invigilates_event(p_event uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from exam_slots s join exam_invigilators i on i.slot_id = s.id
                 where s.calendar_event_id = p_event and i.user_id = auth.uid())
$$;
drop policy calendar_events_select on public.calendar_events;
create policy calendar_events_select on public.calendar_events for select to authenticated
  using (
    (course_id is not null and public.is_course_member(course_id))
    or (course_id is null and public.is_inst_member(institution_id))
    or (kind = 'exam' and public.invigilates_event(id))
  );

create or replace function public.save_exam_slot(
  p_course uuid, p_session int, p_starts timestamptz, p_ends timestamptz, p_room text, p_notes text, p_invigilators uuid[]
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  c record;
  sid uuid;
  ev uuid;
  label text;
begin
  select co.id, co.institution_id, co.semester_id, co.code, co.title into c from courses co where co.id = p_course;
  if c.id is null or not public.has_inst_role(c.institution_id, array['admin', 'registrar']) then
    raise exception 'forbidden';
  end if;
  if p_session not in (1, 2) or p_starts is null or p_ends is null or p_ends <= p_starts or c.semester_id is null then
    raise exception 'invalid';
  end if;
  label := case when (select default_locale from institutions where id = c.institution_id) = 'fr'
             then case when p_session = 2 then 'Rattrapage : ' else 'Examen : ' end
             else case when p_session = 2 then 'Resit: ' else 'Exam: ' end end || c.code || ' ' || c.title;
  select id, calendar_event_id into sid, ev from exam_slots where course_id = p_course and session = p_session;
  if ev is not null and exists (select 1 from calendar_events where id = ev) then
    update calendar_events set title = label, location = nullif(trim(coalesce(p_room, '')), ''), starts_at = p_starts, ends_at = p_ends,
      description = coalesce(p_notes, '')
    where id = ev;
  else
    insert into calendar_events (institution_id, course_id, title, description, location, kind, starts_at, ends_at, created_by)
    values (c.institution_id, p_course, label, coalesce(p_notes, ''), nullif(trim(coalesce(p_room, '')), ''), 'exam', p_starts, p_ends, auth.uid())
    returning id into ev;
  end if;
  insert into exam_slots (institution_id, semester_id, course_id, session, starts_at, ends_at, room, notes, calendar_event_id, created_by)
  values (c.institution_id, c.semester_id, p_course, p_session, p_starts, p_ends, nullif(trim(coalesce(p_room, '')), ''),
          nullif(trim(coalesce(p_notes, '')), ''), ev, auth.uid())
  on conflict (course_id, session) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at,
    room = excluded.room, notes = excluded.notes, calendar_event_id = excluded.calendar_event_id
  returning id into sid;
  delete from exam_invigilators where slot_id = sid and not (user_id = any (coalesce(p_invigilators, '{}')));
  insert into exam_invigilators (slot_id, user_id)
  select sid, u from unnest(coalesce(p_invigilators, '{}')) u
  where exists (select 1 from memberships m where m.institution_id = c.institution_id and m.user_id = u and m.role <> 'student')
  on conflict do nothing;
  perform public.notify(array(select user_id from exam_invigilators where slot_id = sid), c.institution_id, p_course, 'exam',
    jsonb_build_object('course', c.code, 'title', label, 'when', to_char(p_starts at time zone 'Africa/Douala', 'DD/MM HH24:MI'),
                       'room', coalesce(p_room, '')), '/calendar');
  return sid;
end;
$$;

create or replace function public.delete_exam_slot(p_slot uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s record;
begin
  select * into s from exam_slots where id = p_slot;
  if s.id is null or not public.has_inst_role(s.institution_id, array['admin', 'registrar']) then
    raise exception 'forbidden';
  end if;
  delete from exam_slots where id = p_slot;
  delete from calendar_events where id = s.calendar_event_id;
end;
$$;

-- Clashes in a semester's exam timetable: two exams at overlapping times that share students,
-- or the same room.
create or replace function public.exam_clashes(p_semester uuid)
returns table (slot_a uuid, slot_b uuid, code_a text, code_b text, kind text, students int)
language plpgsql stable security definer set search_path = public as $$
declare
  inst uuid := (select institution_id from semesters where id = p_semester);
begin
  if inst is null or not public.has_inst_role(inst, array['admin', 'registrar', 'dean', 'hod']) then
    raise exception 'forbidden';
  end if;
  return query
  select a.id, b.id, ca.code, cb.code,
    case when a.room is not null and a.room = b.room then 'room' else 'students' end,
    (select count(*)::int from enrollments ea join enrollments eb on eb.user_id = ea.user_id
     where ea.course_id = a.course_id and eb.course_id = b.course_id and ea.role = 'student' and eb.role = 'student')
  from exam_slots a
  join exam_slots b on b.semester_id = a.semester_id and a.id < b.id and a.starts_at < b.ends_at and b.starts_at < a.ends_at
  join courses ca on ca.id = a.course_id
  join courses cb on cb.id = b.course_id
  where a.semester_id = p_semester
    and ((a.room is not null and a.room = b.room)
         or exists (select 1 from enrollments ea join enrollments eb on eb.user_id = ea.user_id
                    where ea.course_id = a.course_id and eb.course_id = b.course_id and ea.role = 'student' and eb.role = 'student'))
  order by a.starts_at;
end;
$$;

-- 7. Push wording for the new kinds --------------------------------------------------------

create or replace function public.push_text(p_kind text, p_data jsonb, p_locale text)
returns table (title text, body text) language plpgsql immutable set search_path = public as $$
declare
  fr boolean := p_locale = 'fr';
  d jsonb := coalesce(p_data, '{}'::jsonb);
  course text := coalesce(nullif(d ->> 'course', ''), 'Ardoise');
  t text := coalesce(d ->> 'title', '');
begin
  case p_kind
    when 'announcement' then
      title := course; body := case when fr then 'Nouvelle annonce : ' else 'New announcement: ' end || t;
    when 'assignment' then
      title := course; body := case when fr then 'Nouveau devoir : ' else 'New assignment: ' end || t;
    when 'grade' then
      title := course;
      body := case when fr then 'Note publiée pour « ' || t || ' » : ' else 'Mark posted for “' || t || '”: ' end
        || public.push_num(d ->> 'score', fr) || '/' || public.push_num(d ->> 'points', fr);
    when 'submission' then
      title := course;
      body := coalesce(d ->> 'student', '') || case when fr then ' a rendu « ' || t || ' »' else ' handed in “' || t || '”' end;
    when 'message' then
      title := coalesce(nullif(d ->> 'sender', ''), 'Ardoise'); body := coalesce(d ->> 'subject', '');
    when 'discussion' then
      title := course;
      body := coalesce(d ->> 'author', '') || case when fr then ' a répondu dans « ' || t || ' »' else ' replied in “' || t || '”' end;
    when 'results' then
      title := case when fr then 'Résultats publiés' else 'Results published' end;
      body := concat_ws(', ', nullif(d ->> 'programme', ''), nullif(d ->> 'semester', ''));
    when 'attendance' then
      title := course; body := case when fr then 'Appel enregistré' else 'Attendance recorded' end;
    when 'teaching' then
      title := course; body := case when fr then 'Vous enseignez maintenant ce cours' else 'You now teach this course' end;
    when 'marks_submitted' then
      title := course; body := coalesce(d ->> 'teacher', '') || case when fr then ' a remis les notes à valider' else ' handed in the marks for approval' end;
    when 'marks_approved' then
      title := course; body := case when fr then 'Notes validées' else 'Marks approved' end;
    when 'marks_returned' then
      title := course; body := case when fr then 'Notes renvoyées : ' else 'Marks sent back: ' end || coalesce(d ->> 'note', '');
    when 'marks_due' then
      title := course; body := case when fr then 'Rappel : notes à remettre' else 'Reminder: marks are due' end
        || case when coalesce(d ->> 'deadline', '') <> '' then case when fr then ' avant le ' else ' by ' end || (d ->> 'deadline') else '' end;
    when 'notice' then
      title := coalesce(nullif(d ->> 'author', ''), 'Ardoise'); body := t;
    when 'exam' then
      title := course; body := case when fr then 'Surveillance : ' else 'Invigilation: ' end || t || ', ' || coalesce(d ->> 'when', '')
        || case when coalesce(d ->> 'room', '') <> '' then ', ' || (d ->> 'room') else '' end;
    else
      title := 'Ardoise'; body := '';
  end case;
  title := left(title, 120);
  body := left(body, 300);
  return next;
end;
$$;

-- 8. Access ---------------------------------------------------------------------------------

-- Used by row rules, so signed-in users run them (each answers only about the caller).
revoke execute on function public.deliberation_overseen(uuid), public.oversees_programme(uuid), public.notice_visible(uuid),
  public.invigilates(uuid), public.exam_slot_overseen(uuid), public.invigilates_event(uuid) from public, anon;
grant execute on function public.deliberation_overseen(uuid), public.oversees_programme(uuid), public.notice_visible(uuid),
  public.invigilates(uuid), public.exam_slot_overseen(uuid), public.invigilates_event(uuid) to authenticated;
revoke execute on function public.notify(uuid[], uuid, uuid, text, jsonb, text),
  public.course_teachers(uuid), public.course_reviewers(uuid), public.marks_locked(uuid),
  public.tg_marks_lock_grades(), public.tg_marks_lock_assignments(), public.tg_deliberation_session(),
  public.registration_open(uuid), public.student_active(uuid, uuid), public.notice_recipients(uuid),
  public.can_edit_catalogue_entry(uuid), public.next_level(text)
  from public, anon, authenticated;
revoke execute on function public.submit_course_marks(uuid, text), public.review_course_marks(uuid, boolean, text),
  public.reopen_course_marks(uuid, text), public.remind_course_marks(uuid),
  public.set_semester_dates(uuid, date, date, date), public.marks_board(uuid, uuid, uuid),
  public.set_student_status(uuid, text, text), public.registration_board(uuid, uuid),
  public.registration_students(uuid, uuid, text), public.promotion_preview(uuid, text, uuid, boolean),
  public.promote_students(uuid, text, uuid, uuid, boolean), public.assign_course_teacher(uuid, uuid, boolean),
  public.open_department_course(uuid), public.department_workload(uuid, uuid), public.students_at_risk(uuid, uuid),
  public.post_notice(uuid, text, text, text, uuid, uuid, uuid, text), public.delete_notice(uuid),
  public.save_exam_slot(uuid, int, timestamptz, timestamptz, text, text, uuid[]), public.delete_exam_slot(uuid),
  public.exam_clashes(uuid), public.course_matricules(uuid)
  from public, anon;
grant execute on function public.submit_course_marks(uuid, text), public.review_course_marks(uuid, boolean, text),
  public.reopen_course_marks(uuid, text), public.remind_course_marks(uuid),
  public.set_semester_dates(uuid, date, date, date), public.marks_board(uuid, uuid, uuid),
  public.set_student_status(uuid, text, text), public.registration_board(uuid, uuid),
  public.registration_students(uuid, uuid, text), public.promotion_preview(uuid, text, uuid, boolean),
  public.promote_students(uuid, text, uuid, uuid, boolean), public.assign_course_teacher(uuid, uuid, boolean),
  public.open_department_course(uuid), public.department_workload(uuid, uuid), public.students_at_risk(uuid, uuid),
  public.post_notice(uuid, text, text, text, uuid, uuid, uuid, text), public.delete_notice(uuid),
  public.save_exam_slot(uuid, int, timestamptz, timestamptz, text, text, uuid[]), public.delete_exam_slot(uuid),
  public.exam_clashes(uuid), public.course_matricules(uuid)
  to authenticated;
