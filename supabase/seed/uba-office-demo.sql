-- University of Bamenda: the office's side of the NAHPI Civil Engineering class, for
-- presentations. A head of department and a registrar, marks at every step of the hand-in,
-- the semester's dates, an exam timetable (with one clash to find), attendance that puts a
-- student at risk, and two notices.
--
-- Run after uba-civil-demo.sql and the office tools migration. Safe to run twice (does nothing
-- the second time). The two new sign-ins use the same password as e.tita@demo.ardoise.cm
-- (its hash is copied; no password is written here):
--   hod.civil@demo.ardoise.cm       Prof. Clement Ndah, Head of Civil Engineering and Architecture
--   registrar.uba@demo.ardoise.cm   Mrs Beatrice Fonjong, Registrar
-- Marks: CVLE2101 handed in (to approve), CVLE2105 approved (locked), CVLE2102 sent back,
-- the rest not handed in yet.

do $seed$
declare
  pw text;
  inst uuid;
  sem uuid;
  civil uuid;
  hod uuid;
  reg uuid;
  tita uuid;
  nkwenti uuid;
  c record;
  sid uuid;
  ev uuid;
  nid uuid;
  day0 timestamp;
  i int := 0;
  plan constant jsonb := $json$[
    {"code": "CVLE2101", "day": 0, "hour": 8, "room": "NAHPI Amphi 1", "inv": ["fomba", "nkwenti"]},
    {"code": "CVLE2102", "day": 0, "hour": 13, "room": "Drawing Studio", "inv": ["tita"]},
    {"code": "CVLE2103", "day": 1, "hour": 8, "room": "NAHPI Amphi 2", "inv": ["tita", "nkwenti"]},
    {"code": "CVLE2105", "day": 1, "hour": 13, "room": "NAHPI Amphi 1", "inv": ["fomba"]},
    {"code": "MATE2101", "day": 2, "hour": 8, "room": "Amphi 250", "inv": ["hod"]},
    {"code": "PHYE2101", "day": 2, "hour": 9, "room": "NAHPI Amphi 2", "inv": ["nkwenti"]}
  ]$json$;
begin
  select id into inst from public.institutions where slug = 'uba';
  if inst is null then
    raise notice 'Run uba.sql first.';
    return;
  end if;
  if exists (select 1 from auth.users where email = 'hod.civil@demo.ardoise.cm') then
    raise notice 'UBa office demo already loaded.';
    return;
  end if;
  select encrypted_password into pw from auth.users where email = 'e.tita@demo.ardoise.cm';
  select id into tita from auth.users where email = 'e.tita@demo.ardoise.cm';
  select id into nkwenti from auth.users where email = 'uba.m.nkwenti@demo.ardoise.cm';
  if pw is null then
    raise exception 'Load uba-civil-demo.sql first.';
  end if;
  sem := public.current_semester(inst);
  select d.id into civil from public.departments d join public.faculties f on f.id = d.faculty_id
  where d.institution_id = inst and f.code = 'NAHPI' and d.name = 'Civil Engineering and Architecture';

  -- The two sign-ins.
  for c in select * from (values
      ('hod.civil@demo.ardoise.cm', 'Prof. Clement Ndah', 'hod'),
      ('registrar.uba@demo.ardoise.cm', 'Mrs Beatrice Fonjong', 'registrar')) as v(email, name, role)
  loop
    sid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change_token, reauthentication_token
    ) values (
      '00000000-0000-0000-0000-000000000000', sid, 'authenticated', 'authenticated', c.email, pw, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', c.name, 'locale', 'en'), now(), now(),
      '', '', '', '', '', '', ''
    );
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), sid, sid::text, jsonb_build_object('sub', sid::text, 'email', c.email, 'email_verified', true),
            'email', now(), now(), now());
    update public.profiles set full_name = c.name, locale = 'en' where id = sid;
    if c.role = 'hod' then
      hod := sid;
      insert into public.memberships (institution_id, user_id, role, department_id) values (inst, sid, 'hod', civil);
    else
      reg := sid;
      insert into public.memberships (institution_id, user_id, role) values (inst, sid, 'registrar');
    end if;
  end loop;

  -- The semester's dates: marks due in a week; add/drop closes in ten days.
  update public.semesters set marks_deadline = current_date + 7,
    registration_opens = coalesce(starts_on, current_date - 30), registration_closes = current_date + 10
  where id = sem;

  -- Marks at each step of the hand-in.
  insert into public.course_marks (course_id, institution_id, status, submitted_by, submitted_at, reviewed_by, reviewed_at, note, updated_at)
  select co.id, inst, x.status, (select user_id from public.enrollments where course_id = co.id and role = 'teacher' limit 1),
         now() - (x.days || ' days')::interval,
         case when x.status <> 'submitted' then hod end,
         case when x.status <> 'submitted' then now() - ((x.days - 1) || ' days')::interval end,
         x.note, now()
  from (values ('CVLE2101', 'submitted', 1, 'All CA and examination marks are in.'),
               ('CVLE2105', 'approved', 4, null),
               ('CVLE2102', 'returned', 3, 'Three scripts were re-marked: please update BATE, CHIA and EBOT.')) as x(code, status, days, note)
  join public.courses co on co.institution_id = inst and co.code = x.code and co.semester_id = sem;

  insert into public.notifications (user_id, institution_id, course_id, kind, data, link)
  select hod, inst, co.id, 'marks_submitted', jsonb_build_object('course', co.code, 'title', co.title, 'teacher', 'Dr Ernest Tita'), '/admin/marks'
  from public.courses co where co.institution_id = inst and co.code = 'CVLE2101' and co.semester_id = sem;
  insert into public.notifications (user_id, institution_id, course_id, kind, data, link, read_at)
  select tita, inst, co.id, 'marks_approved', jsonb_build_object('course', co.code, 'title', co.title, 'note', ''),
         '/courses/' || co.id || '/grades', now()
  from public.courses co where co.institution_id = inst and co.code = 'CVLE2105' and co.semester_id = sem;
  insert into public.notifications (user_id, institution_id, course_id, kind, data, link)
  select nkwenti, inst, co.id, 'marks_returned',
         jsonb_build_object('course', co.code, 'title', co.title, 'note', 'Three scripts were re-marked: please update BATE, CHIA and EBOT.'),
         '/courses/' || co.id || '/grades'
  from public.courses co where co.institution_id = inst and co.code = 'CVLE2102' and co.semester_id = sem;

  -- Attendance in Strength of Materials: EBOT has missed three of four sessions.
  for c in select co.id from public.courses co where co.institution_id = inst and co.code = 'CVLE2101' and co.semester_id = sem loop
    for i in 1..4 loop
      insert into public.attendance_sessions (institution_id, course_id, starts_at, topic, created_by)
      values (inst, c.id, now() - ((29 - i * 7) || ' days')::interval, 'Week ' || i, tita)
      returning id into sid;
      insert into public.attendance_records (institution_id, course_id, session_id, student_id, status, marked_by)
      select inst, c.id, sid, e.user_id,
             case when p.email = 'uba.i.ebot@demo.ardoise.cm' and i > 1 then 'absent'
                  when p.email = 'uba.d.bate@demo.ardoise.cm' and i = 3 then 'late' else 'present' end,
             tita
      from public.enrollments e join auth.users p on p.id = e.user_id
      where e.course_id = c.id and e.role = 'student';
    end loop;
  end loop;

  -- The examination timetable, two weeks out. MATE2101 and PHYE2101 overlap and share students.
  day0 := date_trunc('week', (now() at time zone 'Africa/Douala') + interval '14 days');
  for c in
    select x.value as p, co.id, co.code, co.title
    from jsonb_array_elements(plan) x
    join public.courses co on co.institution_id = inst and co.code = x.value ->> 'code' and co.semester_id = sem
  loop
    insert into public.calendar_events (institution_id, course_id, title, description, location, kind, starts_at, ends_at, created_by)
    values (inst, c.id, 'Exam: ' || c.code || ' ' || c.title, 'Bring your student card.', c.p ->> 'room', 'exam',
            (day0 + make_interval(days => (c.p ->> 'day')::int, hours => (c.p ->> 'hour')::int)) at time zone 'Africa/Douala',
            (day0 + make_interval(days => (c.p ->> 'day')::int, hours => (c.p ->> 'hour')::int + 3)) at time zone 'Africa/Douala', reg)
    returning id into ev;
    insert into public.exam_slots (institution_id, semester_id, course_id, session, starts_at, ends_at, room, notes, calendar_event_id, created_by)
    values (inst, sem, c.id, 1,
            (day0 + make_interval(days => (c.p ->> 'day')::int, hours => (c.p ->> 'hour')::int)) at time zone 'Africa/Douala',
            (day0 + make_interval(days => (c.p ->> 'day')::int, hours => (c.p ->> 'hour')::int + 3)) at time zone 'Africa/Douala',
            c.p ->> 'room', 'Bring your student card.', ev, reg)
    returning id into sid;
    insert into public.exam_invigilators (slot_id, user_id)
    select sid, case when k = 'hod' then hod else (select id from auth.users where email = case k
             when 'tita' then 'e.tita@demo.ardoise.cm' when 'nkwenti' then 'uba.m.nkwenti@demo.ardoise.cm'
             when 'fomba' then 'uba.s.fomba@demo.ardoise.cm' end) end
    from jsonb_array_elements_text(c.p -> 'inv') k;
  end loop;

  -- Two notices: the registrar to everyone, the head to the department.
  insert into public.notices (institution_id, audience, title, body, author_id, created_at)
  values (inst, 'everyone', 'First semester examinations',
          'The first semester examinations start in two weeks. The timetable is on your calendar. Add/drop closes in ten days: hand in your Form B before then.',
          reg, now() - interval '1 day')
  returning id into nid;
  insert into public.notifications (user_id, institution_id, kind, data, link)
  select r.user_id, inst, 'notice', jsonb_build_object('title', 'First semester examinations', 'author', 'Mrs Beatrice Fonjong'), '/notices'
  from public.notice_recipients(nid) r where r.user_id <> reg;
  insert into public.notices (institution_id, department_id, audience, title, body, author_id)
  values (inst, civil, 'staff', 'Department meeting on Friday',
          'Civil Engineering staff meet on Friday at 10:00 in the Structures Lab: marks hand-in, invigilation and next semester''s courses.', hod)
  returning id into nid;
  insert into public.notifications (user_id, institution_id, kind, data, link)
  select r.user_id, inst, 'notice', jsonb_build_object('title', 'Department meeting on Friday', 'author', 'Prof. Clement Ndah'), '/notices'
  from public.notice_recipients(nid) r where r.user_id <> hod;
end
$seed$;
