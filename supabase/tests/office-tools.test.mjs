// Office tools: marks approval and locks, results for heads, resit sessions, registration,
// moving up a year, department tools, notices, exam timetable.
import { setup } from './harness.mjs';

const { db, ids, as, check, expectError, done, createSchool } = await setup(['A', 'R', 'H', 'H2', 'T', 'T2', 'S1', 'S2', 'S3', 'S4']);
const q = async (sql, params = []) => {
  await db.query(`select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`);
  return (await db.query(sql, params)).rows;
};
const one = async (sql, params) => (await q(sql, params))[0];

const inst = await createSchool('A', 'Uni A', 'uni-a');
const fac = await one(`insert into public.faculties (institution_id, name, code) values ($1, 'NAHPI', 'NAHPI') returning id`, [inst]);
const civ = await one(`insert into public.departments (institution_id, faculty_id, name) values ($1, $2, 'Civil') returning id`, [inst, fac.id]);
const mec = await one(`insert into public.departments (institution_id, faculty_id, name) values ($1, $2, 'Mechanical') returning id`, [inst, fac.id]);
const prog = await one(`insert into public.programmes (institution_id, department_id, name, code) values ($1, $2, 'B.Eng Civil', 'CVLE') returning id`, [inst, civ.id]);
const yr = await one(`insert into public.academic_years (institution_id, label, is_current, starts_on) values ($1, '2026-2027', true, current_date - 40) returning id`, [inst]);
const next = await one(`insert into public.academic_years (institution_id, label, is_current, starts_on) values ($1, '2027-2028', false, current_date + 330) returning id`, [inst]);
const sem1 = await one(`insert into public.semesters (institution_id, academic_year_id, label, starts_on, ends_on) values ($1, $2, 'First Semester', current_date - 30, current_date + 60) returning id`, [inst, yr.id]);
const sem2 = await one(`insert into public.semesters (institution_id, academic_year_id, label, starts_on, ends_on) values ($1, $2, 'Second Semester', current_date + 61, current_date + 200) returning id`, [inst, yr.id]);
await q(`insert into public.memberships (institution_id, user_id, role) values ($1, $2, 'registrar')`, [inst, ids.R]);
await q(`insert into public.memberships (institution_id, user_id, role, department_id) values ($1, $2, 'hod', $3), ($1, $4, 'hod', $5)`, [inst, ids.H, civ.id, ids.H2, mec.id]);
await q(`insert into public.memberships (institution_id, user_id, role, department_id) values ($1, $2, 'teacher', $3), ($1, $4, 'teacher', $5)`, [inst, ids.T, civ.id, ids.T2, mec.id]);
for (const [s, mat] of [['S1', 'UBA26E0001'], ['S2', 'UBA26E0002'], ['S3', 'UBA26E0003'], ['S4', 'UBA26E0004']]) {
  await q(`insert into public.memberships (institution_id, user_id, role) values ($1, $2, 'student')`, [inst, ids[s]]);
  await q(`insert into public.student_roster (institution_id, matricule, full_name, claimed_by, claimed_at) values ($1, $2, $3, $4, now())`, [inst, mat, `Student ${s}`, ids[s]]);
}
const cat = async (code, dep, level = 1, sem = 1) => {
  const c = await one(`insert into public.catalogue_courses (institution_id, code, title, level, semester_no, credits) values ($1, $2, $2, $3, $4, 3) returning id`, [inst, code, level, sem]);
  if (dep) await q(`insert into public.catalogue_course_departments values ($1, $2)`, [c.id, dep]);
  return c.id;
};
const cvleCat = await cat('CVLE2101', civ.id);
await cat('CVLE2102', civ.id);
const mechCat = await cat('MECH2101', mec.id);
const pe = {};
for (const s of ['S1', 'S2', 'S3']) {
  pe[s] = (await one(`insert into public.programme_enrollments (institution_id, programme_id, academic_year_id, level, student_id) values ($1, $2, $3, '200', $4) returning id`, [inst, prog.id, yr.id, ids[s]])).id;
}
// S3 is suspended: no more automatic courses.
await as('R', `select public.set_student_status($1, 'suspended', 'Fees')`, [pe.S3]);
await expectError('only the office changes a student\'s status', () => as('H', `select public.set_student_status($1, 'active')`, [pe.S3]), 'forbidden');

const cid = (await as('T', `select public.teach_catalogue_course($1) as id`, [cvleCat])).rows[0].id;
const members = async (c) => (await q(`select user_id from public.enrollments where course_id = $1 and role = 'student'`, [c])).map((r) => r.user_id);
const m0 = await members(cid);
check('an active student joins on their own, a suspended one does not', m0.includes(ids.S1) && m0.includes(ids.S2) && !m0.includes(ids.S3));

// ---- Marks -------------------------------------------------------------------------------
const ca = await one(`insert into public.assignments (course_id, title, points_possible, component, published) values ($1, 'CA', 30, 'cc', true) returning id`, [cid]);
const ex = await one(`insert into public.assignments (course_id, title, points_possible, component, published) values ($1, 'Exam', 70, 'exam', true) returning id`, [cid]);
await as('T', `insert into public.grades (institution_id, course_id, assignment_id, student_id, score) values ($1, $2, $3, $4, 20), ($1, $2, $5, $4, 40), ($1, $2, $3, $6, 10)`, [inst, cid, ca.id, ids.S1, ex.id, ids.S2]);
let board = (await as('H', `select * from public.marks_board($1, $2)`, [inst, sem1.id])).rows;
const row = board.find((b) => b.code === 'CVLE2101');
check('the head\'s marks board shows the course: students, CA and exam entered', row && row.students === 2 && row.ca_done === 2 && row.exam_done === 1 && row.status === 'open');
check('a head sees only their department\'s courses', (await as('H2', `select * from public.marks_board($1, $2)`, [inst, sem1.id])).rows.length === 0);
await expectError('a lecturer has no marks board', () => as('T', `select * from public.marks_board($1, $2)`, [inst, sem1.id]), 'forbidden');

await expectError('only the course\'s lecturer submits its marks', () => as('T2', `select public.submit_course_marks($1)`, [cid]), 'forbidden');
await as('T', `select public.submit_course_marks($1, 'All in')`, [cid]);
check('submitting tells the head of department', (await q(`select count(*)::int n from public.notifications where user_id = $1 and kind = 'marks_submitted'`, [ids.H]))[0].n === 1);
await expectError('another department\'s head cannot approve', () => as('H2', `select public.review_course_marks($1, true)`, [cid]), 'forbidden');
await expectError('sending back needs a reason', () => as('H', `select public.review_course_marks($1, false, '')`, [cid]), 'note_required');
await as('H', `select public.review_course_marks($1, false, 'S2 exam missing')`, [cid]);
check('sent back: the lecturer is told why', (await q(`select data->>'note' as n from public.notifications where user_id = $1 and kind = 'marks_returned'`, [ids.T]))[0]?.n === 'S2 exam missing');
await as('T', `insert into public.grades (institution_id, course_id, assignment_id, student_id, score) values ($1, $2, $3, $4, 35)`, [inst, cid, ex.id, ids.S2]);
await as('T', `select public.submit_course_marks($1)`, [cid]);
await as('H', `select public.review_course_marks($1, true)`, [cid]);
check('approved', (await one(`select status from public.course_marks where course_id = $1`, [cid])).status === 'approved');
await expectError('approved marks are locked for the lecturer', () => as('T', `update public.grades set score = 29 where assignment_id = $1 and student_id = $2`, [ca.id, ids.S1]), 'marks_locked');
await expectError('no new published exam either', () => as('T', `insert into public.assignments (course_id, title, points_possible, component, published) values ($1, 'Exam 2', 70, 'exam', true)`, [cid]), 'marks_locked');
const rs = (await as('T', `insert into public.assignments (course_id, title, points_possible, component, published) values ($1, 'Resit', 70, 'resit', true) returning id`, [cid])).rows[0];
await as('T', `insert into public.grades (institution_id, course_id, assignment_id, student_id, score) values ($1, $2, $3, $4, 50)`, [inst, cid, rs.id, ids.S2]);
check('resit marks stay open after approval', (await q(`select 1 from public.grades where assignment_id = $1`, [rs.id])).length === 1);
await expectError('reopening needs a reason', () => as('R', `select public.reopen_course_marks($1, ' ')`, [cid]), 'note_required');
await expectError('only the office reopens', () => as('H', `select public.reopen_course_marks($1, 'x')`, [cid]), 'forbidden');
await as('R', `select public.reopen_course_marks($1, 'Correction requested')`, [cid]);
await as('T', `update public.grades set score = 22 where assignment_id = $1 and student_id = $2`, [ca.id, ids.S1]);
check('reopened marks can be changed again', Number((await one(`select score from public.grades where assignment_id = $1 and student_id = $2`, [ca.id, ids.S1])).score) === 22);

await expectError('only the office sets the dates', () => as('H', `select public.set_semester_dates($1, current_date - 1, null, null)`, [sem1.id]), 'forbidden');
await as('R', `select public.set_semester_dates($1, current_date - 1, null, null)`, [sem1.id]);
board = (await as('R', `select * from public.marks_board($1, $2)`, [inst, sem1.id])).rows;
check('past the deadline, returned or open marks are late', board.find((b) => b.code === 'CVLE2101').late === true);
check('a reminder reaches the lecturer', (await as('H', `select public.remind_course_marks($1) as n`, [cid])).rows[0].n === 1
  && (await q(`select 1 from public.notifications where user_id = $1 and kind = 'marks_due'`, [ids.T])).length === 1);

// ---- Results for heads; resit session ----------------------------------------------------
const d1 = await one(`insert into public.deliberations (institution_id, programme_id, semester_id, level, status) values ($1, $2, $3, '200', 'draft') returning id`, [inst, prog.id, sem1.id]);
await q(`insert into public.deliberation_results (institution_id, deliberation_id, student_id, student_name, ue_results, semester_average, credits_earned, credits_total, decision) values ($1, $2, $3, 'S1', '[]', 14, 30, 30, 'admitted'), ($1, $2, $4, 'S2', '[]', 8, 20, 30, 'resit')`, [inst, d1.id, ids.S1, ids.S2]);
check('the head of the programme\'s department reads its deliberation', (await as('H', `select id from public.deliberations`)).rows.length === 1
  && (await as('H', `select id from public.deliberation_results`)).rows.length === 2);
check('another department\'s head does not', (await as('H2', `select id from public.deliberations`)).rows.length === 0);
await expectError('no resit session before the first is published',
  () => as('R', `insert into public.deliberations (institution_id, programme_id, semester_id, level, session) values ($1, $2, $3, '200', 2)`, [inst, prog.id, sem1.id]), 'first_session_not_published');
await q(`update public.deliberations set status = 'locked' where id = $1`, [d1.id]);
await q(`update public.deliberations set status = 'published' where id = $1`, [d1.id]);
const d1b = (await as('R', `insert into public.deliberations (institution_id, programme_id, semester_id, level, session) values ($1, $2, $3, '200', 2) returning id`, [inst, prog.id, sem1.id])).rows[0];
check('then the resit session is its own deliberation', !!d1b.id);

// ---- Moving up a year --------------------------------------------------------------------
const lv = (await q(`select public.next_level('200') a, public.next_level('L1') b, public.next_level('Year 2') c, public.next_level('M1') d, public.next_level('Level 300') e`))[0];
check('the next level is written the same way', lv.a === '300' && lv.b === 'L2' && lv.c === 'Year 3' && lv.d === 'M2' && lv.e === 'Level 400');
// Second semester published too, S1 admitted again, S2 not.
const d2 = await one(`insert into public.deliberations (institution_id, programme_id, semester_id, level, status) values ($1, $2, $3, '200', 'draft') returning id`, [inst, prog.id, sem2.id]);
await q(`insert into public.deliberation_results (institution_id, deliberation_id, student_id, student_name, ue_results, semester_average, credits_earned, credits_total, decision) values ($1, $2, $3, 'S1', '[]', 13, 30, 30, 'admitted'), ($1, $2, $4, 'S2', '[]', 11, 30, 30, 'admitted')`, [inst, d2.id, ids.S1, ids.S2]);
await q(`update public.deliberations set status = 'locked' where id = $1`, [d2.id]);
await q(`update public.deliberations set status = 'published' where id = $1`, [d2.id]);
const prev = (await as('R', `select * from public.promotion_preview($1, '200', $2)`, [prog.id, yr.id])).rows;
const out = Object.fromEntries(prev.map((p) => [p.full_name, p.outcome + ':' + p.next_level]));
check('admitted in every semester moves up; not admitted repeats; suspended is skipped',
  out['User S1'] === 'promote:300' && out['User S2'] === 'repeat:200' && out['User S3'] === 'skip:200');
await expectError('only the office moves students up', () => as('H', `select public.promote_students($1, '200', $2, $3)`, [prog.id, yr.id, next.id]), 'forbidden');
const moved = (await as('R', `select public.promote_students($1, '200', $2, $3) as r`, [prog.id, yr.id, next.id])).rows[0].r;
check('they are placed in the new year', moved.promoted === 1 && moved.repeating === 1 && moved.skipped === 1
  && (await q(`select level from public.programme_enrollments where academic_year_id = $1 and student_id = $2`, [next.id, ids.S1]))[0]?.level === '300');
const grad = (await as('R', `select * from public.promotion_preview($1, '200', $2, true)`, [prog.id, yr.id])).rows;
check('in a final year the admitted graduate', grad.find((g) => g.full_name === 'User S1').outcome === 'graduate');

// ---- Registration -------------------------------------------------------------------------
let reg = (await as('R', `select * from public.registration_board($1, $2)`, [inst, sem1.id])).rows;
check('the registration board counts placed, inactive and courseless students', reg.length === 1 && reg[0].placed === 2 && reg[0].inactive === 1 && reg[0].no_courses === 0);
check('the head sees their programmes on it', (await as('H', `select * from public.registration_board($1, $2)`, [inst, sem1.id])).rows.length === 1
  && (await as('H2', `select * from public.registration_board($1, $2)`, [inst, sem1.id])).rows.length === 0);
const list = (await as('H', `select * from public.registration_students($1, $2, '200')`, [sem1.id, prog.id])).rows;
check('and the students, with their matricule and status', list.length === 3 && list.find((s) => s.matricule === 'UBA26E0003').status === 'suspended');
await as('R', `select public.set_semester_dates($1, null, current_date + 5, current_date + 20)`, [sem1.id]);
await expectError('outside the add/drop period, no Form B', () => as('S1', `select public.form_b_apply($1, $2)`, ['a'.repeat(64), 'Matricule UBA26E0001 2026/2027 FIRST SEMESTER CVLE2101']), 'registration_closed');
await expectError('and no dropping', () => as('S2', `select public.drop_course($1)`, [cid]), 'registration_closed');
await as('R', `select public.set_semester_dates($1, null, null, null)`, [sem1.id]);
await expectError('a suspended student cannot register', () => as('S3', `select public.form_b_apply($1, $2)`, ['b'.repeat(64), 'Matricule UBA26E0003 2026/2027 FIRST SEMESTER CVLE2101']), 'not_active');

// ---- Department tools ----------------------------------------------------------------------
await expectError('a head cannot staff another department\'s course', () => as('H2', `select public.assign_course_teacher($1, $2, true)`, [cid, ids.T2]), 'forbidden');
await as('H', `select public.assign_course_teacher($1, $2, true)`, [cid, ids.T2]);
check('the head puts a lecturer on a course, who is told', (await q(`select role from public.enrollments where course_id = $1 and user_id = $2`, [cid, ids.T2]))[0]?.role === 'teacher'
  && (await q(`select 1 from public.notifications where user_id = $1 and kind = 'teaching'`, [ids.T2])).length === 1);
const load = (await as('H', `select * from public.department_workload($1, $2)`, [civ.id, sem1.id])).rows;
check('workload: their own lecturers and those teaching their courses', load.find((l) => l.user_id === ids.T)?.courses === 1
  && load.find((l) => l.user_id === ids.T2)?.in_department === false);
await as('H', `select public.assign_course_teacher($1, $2, false)`, [cid, ids.T2]);
check('and takes them off', (await q(`select 1 from public.enrollments where course_id = $1 and user_id = $2`, [cid, ids.T2])).length === 0);
const opened = (await as('H', `select public.open_department_course($1) as id`, [await one(`select id from public.catalogue_courses where code = 'CVLE2102'`).then((r) => r.id)])).rows[0].id;
check('a head opens a department course for the semester', !!opened);
await expectError('but not another department\'s', () => as('H', `select public.open_department_course($1)`, [mechCat]), 'forbidden');
// S2: weak CA (10/30), and absent at 3 of 4 sessions.
for (let i = 0; i < 4; i++) {
  const s = await one(`insert into public.attendance_sessions (institution_id, course_id) values ($1, $2) returning id`, [inst, cid]);
  await q(`insert into public.attendance_records (institution_id, course_id, session_id, student_id, status) values ($1, $2, $3, $4, $5)`, [inst, cid, s.id, ids.S2, i === 0 ? 'present' : 'absent']);
}
const risk = (await as('H', `select * from public.students_at_risk($1, $2)`, [civ.id, sem1.id])).rows;
check('students at risk: low attendance and weak CA', risk.some((r) => r.student_id === ids.S2 && r.reason === 'attendance' && Number(r.value) === 25)
  && risk.some((r) => r.student_id === ids.S2 && r.reason === 'continuous_assessment') && !risk.some((r) => r.student_id === ids.S1));

await expectError('a head cannot post to another department', () => as('H2', `select public.post_notice($1, 'x', 'y', 'everyone', null, $2)`, [inst, civ.id]), 'forbidden');
const posted = (await as('H', `select public.post_notice($1, 'Department meeting', 'Friday 10am', 'everyone', null, $2) as r`, [inst, civ.id])).rows[0].r;
check('a department notice reaches its students and lecturers', posted.recipients >= 3);
check('they see it', (await as('S1', `select title from public.notices`)).rows[0]?.title === 'Department meeting'
  && (await as('T', `select 1 from public.notices`)).rows.length === 1);
check('another department does not', (await as('T2', `select 1 from public.notices`)).rows.length === 0);
check('nor a suspended student', (await as('S3', `select 1 from public.notices`)).rows.length === 0);
const lvlNotice = (await as('R', `select public.post_notice($1, 'Level 200', 'x', 'students', null, null, $2, '200') as r`, [inst, prog.id])).rows[0].r;
check('the registrar reaches one programme\'s level', lvlNotice.recipients === 2);
await expectError('a student cannot delete it', () => as('S1', `select public.delete_notice($1)`, [posted.id]), 'forbidden');

await expectError('a head cannot edit another department\'s catalogue entry',
  () => as('H2', `select public.catalogue_save($1, $2, 'CVLE2101', 'Changed', 1, 1, 3, '{}')`, [inst, cvleCat]), 'forbidden');
await as('H', `select public.catalogue_save($1, $2, 'CVLE2101', 'Strength I', 1, 1, 3, $3::uuid[])`, [inst, cvleCat, [civ.id]]);
check('but edits their own', (await one(`select title from public.catalogue_courses where id = $1`, [cvleCat])).title === 'Strength I');
await expectError('imports stay with the office', () => as('H', `select public.catalogue_import($1, '[]'::jsonb)`, [inst]), 'forbidden');
check('the search says what the reader may edit', (await as('H', `select code, editable from public.catalogue_search($1)`, [inst])).rows
  .every((r) => r.editable === (r.code !== 'MECH2101')));

// ---- Exam timetable ------------------------------------------------------------------------
const mech = (await as('T2', `select public.teach_catalogue_course($1) as id`, [mechCat])).rows[0].id;
await q(`insert into public.enrollments (institution_id, course_id, user_id, role) values ($1, $2, $3, 'student')`, [inst, mech, ids.S1]);
const at = (h) => `2027-02-10 ${h}:00+01`;
await expectError('only the office plans exams', () => as('H', `select public.save_exam_slot($1, 1, $2, $3, 'Amphi 1', null, '{}')`, [cid, at(8), at(10)]), 'forbidden');
const slotA = (await as('R', `select public.save_exam_slot($1, 1, $2, $3, 'Amphi 1', null, $4::uuid[]) as id`, [cid, at(8), at(10), [ids.T2]])).rows[0].id;
check('an exam goes on the course calendar', (await q(`select kind, location from public.calendar_events where course_id = $1 and kind = 'exam'`, [cid]))[0]?.location === 'Amphi 1');
check('its invigilator is told and sees it', (await q(`select 1 from public.notifications where user_id = $1 and kind = 'exam'`, [ids.T2])).length === 1
  && (await as('T2', `select id from public.exam_slots where id = $1`, [slotA])).rows.length === 1);
check('and on their calendar, though not in the course', (await as('T2', `select 1 from public.calendar_events where course_id = $1 and kind = 'exam'`, [cid])).rows.length === 1);
check('the course\'s students see it', (await as('S1', `select id from public.exam_slots`)).rows.length === 1);
await as('R', `select public.save_exam_slot($1, 1, $2, $3, 'Amphi 2', null, '{}')`, [mech, at(9), at(11)]);
let clashes = (await as('R', `select * from public.exam_clashes($1)`, [sem1.id])).rows;
check('two exams at once that share a student clash', clashes.length === 1 && clashes[0].kind === 'students' && clashes[0].students === 1);
await as('R', `select public.save_exam_slot($1, 1, $2, $3, 'Amphi 2', null, '{}')`, [mech, at(14), at(16)]);
check('moving one clears it, and moves its calendar entry', (await as('R', `select * from public.exam_clashes($1)`, [sem1.id])).rows.length === 0
  && (await q(`select count(*)::int n from public.calendar_events where course_id = $1 and kind = 'exam'`, [mech]))[0].n === 1);
await as('R', `select public.delete_exam_slot($1)`, [slotA]);
check('deleting an exam takes it off the calendar', (await q(`select 1 from public.calendar_events where course_id = $1 and kind = 'exam'`, [cid])).length === 0);

const mats = (await as('T', `select * from public.course_matricules($1)`, [cid])).rows;
check('the lecturer gets the matricules for the mark sheet', mats.some((m) => m.user_id === ids.S1 && m.matricule === 'UBA26E0001'));
await expectError('a student does not', () => as('S1', `select * from public.course_matricules($1)`, [cid]), 'forbidden');
const push = (await q(`select title, body from public.push_text('marks_returned', '{"course":"CVLE2101","note":"S2 missing"}', 'en')`))[0];
check('phones get the new kinds worded', push.title === 'CVLE2101' && push.body === 'Marks sent back: S2 missing');
done();
