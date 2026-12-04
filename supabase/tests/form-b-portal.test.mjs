// Form B as the University of Bamenda's portal prints it: the text below is laid out exactly as
// unpdf reads two real forms (Dec 2026); names, matricules and lecturers are invented.
// The catalogue learns the courses it doesn't have yet.
import { setup } from './harness.mjs';

const { db, ids, as, check, expectError, done, createSchool } = await setup(['A', 'T', 'S1', 'S2', 'S3']);
const q = async (sql, params = []) => {
  await db.query(`select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`);
  return (await db.query(sql, params)).rows;
};
const one = async (sql, params) => (await q(sql, params))[0];

const inst = await createSchool('A', 'University of Bamenda', 'uba');
const htttc = await one(`insert into public.faculties (institution_id, name, code) values ($1, 'Higher Technical Teacher Training College', 'HTTTC') returning id`, [inst]);
const nahpi = await one(`insert into public.faculties (institution_id, name, code) values ($1, 'National Higher Polytechnic Institute', 'NAHPI') returning id`, [inst]);
const fsc = await one(`insert into public.departments (institution_id, faculty_id, name) values ($1, $2, 'Fundamental Science') returning id`, [inst, htttc.id]);
const mech = await one(`insert into public.departments (institution_id, faculty_id, name) values ($1, $2, 'Mechanical Engineering') returning id`, [inst, htttc.id]);
await q(`insert into public.departments (institution_id, faculty_id, name) values ($1, $2, 'Mechanical Engineering')`, [inst, nahpi.id]);
const dipet = await one(`insert into public.programmes (institution_id, department_id, name, code) values ($1, $2, 'DIPET II in Mechanical Manufacturing', 'MEET') returning id`, [inst, mech.id]);
const yr = await one(`insert into public.academic_years (institution_id, label, is_current, starts_on) values ($1, '2026/2027', true, current_date - 40) returning id`, [inst]);
await q(`insert into public.semesters (institution_id, academic_year_id, label, starts_on, ends_on) values ($1, $2, 'First Semester', current_date - 30, current_date + 60)`, [inst, yr.id]);
await q(`insert into public.semesters (institution_id, academic_year_id, label, starts_on, ends_on) values ($1, $2, 'Second Semester', current_date + 61, current_date + 200)`, [inst, yr.id]);
await q(`insert into public.memberships (institution_id, user_id, role, department_id) values ($1, $2, 'teacher', $3)`, [inst, ids.T, mech.id]);
const student = async (key, mat) => {
  await q(`insert into public.memberships (institution_id, user_id, role) values ($1, $2, 'student')`, [inst, ids[key]]);
  await q(`insert into public.student_roster (institution_id, matricule, full_name, claimed_by, claimed_at) values ($1, $2, $3, $4, now())`, [inst, mat, `Student ${key}`, ids[key]]);
};
await student('S1', 'UBA25T0333');
await student('S2', 'UBA26HBP042');
await student('S3', 'UBA25T033');
await q(`insert into public.programme_enrollments (institution_id, programme_id, academic_year_id, level, student_id) values ($1, $2, $3, 'DIPET II', $4)`, [inst, dipet.id, yr.id, ids.S1]);

// What the prepared list has (no credits), as for UBa.
const cat = async (code, title, dep) => {
  const c = await one(`insert into public.catalogue_courses (institution_id, code, title, level, semester_no, source) values ($1, $2, $3, 5, 1, 'import') returning id`, [inst, code, title]);
  await q(`insert into public.catalogue_course_departments values ($1, $2)`, [c.id, dep]);
};
await cat('FSCT6101', 'Advanced Engineering Mathematics II', fsc.id);
await cat('FSCT6102', 'Advanced Operational Research', fsc.id);
for (const [code, title] of [['MEET6112', 'Computer-Aided Manufacturing II'], ['MEET6113', 'Jig & Fixture, Reliability, Cost Estimations'],
  ['MEET6114', 'Production Management'], ['MEET6115', 'Advanced Machining']]) await cat(code, title, mech.id);

const dipetForm = `Name: TANYI BRANDON AKO
Matriculation N°: UBA25T0333
Major: DIPET II in MECHANICAL
MANUFACTURING
Minor: none
DEPARTMENT: Mechanical
Engineering
First Semester
Academic Year: 2026/2027
Printed Date: December 04, 2026
REGISTERED COURSES
S/N Course
Code Course Title Credit
Value
Course
Status Course Instructor(s)
Elective Courses
1 FSCT6101 ADVANCED ENGINEERING
MATHEMATICS II 3 E
DR. A LECTURER
Dr. B Lecturer
Dr. B Lecturer
2 FSCT6102 ADVANCED OPERATIONAL RESEARCH 3 E
Dr. B Lecturer
3 MEET6112 COMPUTER-AIDED MANUFACTURING II 3 E
MR. C LECTURER
4 MEET6113 JIG & FIXTURE, RELIABILITY, COST
ESTIMATIONS 3 E
MR. C LECTURER
5 MEET6114 PRODUCTION MANAGEMENT 2 E
MR. C LECTURER
6 MEET6115 ADVANCED MACHINING 3 E
MR. C LECTURER
7 MEET6117 INTRODUCTION TO CONTROL
ENGINEERING 3 E
MR. C LECTURER
8 MEET6118 HEAT TRANSFER IN INTERNAL
COMBUSTIO 3 E
MR. C LECTURER
9 MEET6119 ADVANCED APPLIED DIDACTIC FOR
MEE 2 E
MR. C LECTURER
10 SEDT6120 MEASUREMENT AND EVALUATION IN
EDUCATION 4 E
Mrs D Lecturer
Dr. E Lecturer
11 EDUT6101 INDUSTRIAL INTERNSHIP 2 E
Total Credit Value 31`;

const mtechForm = `Name: TANYI BRANDON AKO
Matriculation N°: UBA26HBP042
Major: M-TECH IN MECHANICAL
AND PRODUCTION ENGINEERING
Minor: none
DEPARTMENT: MECHANICAL
ENGINEERING
First Semester
Academic Year: 2026/2027
Printed Date: December 04, 2026
REGISTERED COURSES
S/N Course
Code Course Title Credit
Value
Course
Status
Course
Instructor(s)
Major Courses
1 MEPP5101 COMPUTER AIDED ENGINEERING 4 C
2 MEPP5102 ADVANCED FLUID MECHANICS AND HEAT TRANSFER 4 C
3 MEPP5103 MECHANICAL VIBRATIONS 4 C
4 MEPP5104 ADVANCED MACHINING PROCESSES 4 C
5 MEPP5105 MANUFACTURING PLANNING AND CONTROL 3 C
6 MEPP5106 PRODUCT DESIGN AND MANUFACTURING 3 C
7 MEPP5107 INSPECTION AND TESTING IN MANUFACTURING 4 C
8 MEPP5108 MANUFACTURING PRACTICAL I (CONVENTIONAL
MACHINING PROCESSES) 4 C
Total Credit Value 30`;

const SHA = (c) => c.repeat(64);
const read = async (key, text) => (await as(key, `select public.form_b_check($1, $2) as r`, [SHA('a'), text])).rows[0].r;

// The DIPET II form: six courses the catalogue has, five it doesn't.
const r1 = await read('S1', dipetForm);
check('the header is read: matricule, name, major, department, semester, year',
  r1.form_matricule === 'UBA25T0333' && r1.matricule_ok === true && r1.name === 'Tanyi Brandon Ako'
  && r1.major === 'DIPET II in MECHANICAL MANUFACTURING' && r1.department === 'Mechanical Engineering'
  && r1.semester === 'First Semester' && r1.year_ok === true);
check('all eleven lines are read, and they add up to the printed total',
  r1.courses.length === 11 && r1.credits_form === 31 && r1.courses.reduce((s, c) => s + Number(c.credits), 0) === 31 && r1.unknown.length === 0);
const byCode = Object.fromEntries(r1.courses.map((c) => [c.code, c]));
check('known courses keep the catalogue title and take the form\'s credits',
  byCode.MEET6113.learned === false && byCode.MEET6113.title === 'Jig & Fixture, Reliability, Cost Estimations' && Number(byCode.MEET6113.credits) === 3);
check('new courses come with the form\'s title and credits',
  byCode.MEET6117.learned === true && byCode.MEET6117.title === 'Introduction to Control Engineering' && Number(byCode.MEET6117.credits) === 3
  && byCode.SEDT6120.title === 'Measurement and Evaluation in Education' && byCode.MEET6119.title === 'Advanced Applied Didactic for Mee');

const applied = (await as('S1', `select public.form_b_apply($1, $2) as r`, [SHA('a'), dipetForm])).rows[0].r;
check('registering: eleven courses, five learned', applied.registered === 11 && applied.learned === 5 && applied.waiting === 11);
const learned = await q(`select cc.code, cc.title, cc.level, cc.semester_no, cc.credits, cc.source, cc.created_by,
  (select array_agg(d.name || '/' || f.code) from public.catalogue_course_departments cd join public.departments d on d.id = cd.department_id
     join public.faculties f on f.id = d.faculty_id where cd.catalogue_id = cc.id) deps
  from public.catalogue_courses cc where cc.source = 'form_b' order by cc.code`);
const L = Object.fromEntries(learned.map((l) => [l.code, l]));
check('the catalogue learns them, marked as from a Form B, first semester, no year',
  learned.length === 5 && learned.every((l) => l.level === null && l.semester_no === 1 && l.created_by === ids.S1)
  && Number(L.MEET6118.credits) === 3 && L.MEET6118.title === 'Heat Transfer in Internal Combustio');
check('a learned course goes to the department of its prefix', L.MEET6117.deps?.join() === 'Mechanical Engineering/HTTTC');
check('else to the student\'s own department', L.SEDT6120.deps?.join() === 'Mechanical Engineering/HTTTC' && L.EDUT6101.deps?.join() === 'Mechanical Engineering/HTTTC');
check('missing credits on known entries are filled in', Number((await one(`select credits from public.catalogue_courses where code = 'FSCT6101'`)).credits) === 3);
check('the eleven courses are on the student\'s registration', (await q(`select 1 from public.roster_courses rc join public.student_roster sr on sr.id = rc.roster_id where sr.claimed_by = $1`, [ids.S1])).length === 11);

// A lecturer opens a learned course: the student joins it through the Form B, nobody else by year.
const learnedId = L.MEET6117 && (await one(`select id from public.catalogue_courses where code = 'MEET6117'`)).id;
const opened = (await as('T', `select public.teach_catalogue_course($1) as id`, [learnedId])).rows[0].id;
const members = (await q(`select user_id from public.enrollments where course_id = $1 and role = 'student'`, [opened])).map((m) => m.user_id);
check('opening a learned course lets the registered student in', members.length === 1 && members[0] === ids.S1);
check('the office sees where the entry came from', (await as('A', `select code, source from public.catalogue_search($1, 'MEET6117')`, [inst])).rows[0]?.source === 'form_b');

// The M-Tech form: nothing in the catalogue; the department name is shared by two faculties.
const r2 = await read('S2', mtechForm);
check('an M-Tech form: all eight courses are new, 30 credits', r2.major === 'M-Tech in Mechanical and Production Engineering' && r2.department === 'Mechanical Engineering' && r2.courses.length === 8 && r2.courses.every((c) => c.learned) && r2.credits_form === 30
  && r2.courses.find((c) => c.code === 'MEPP5108').title === 'Manufacturing Practical I (Conventional Machining Processes)');
await as('S2', `select public.form_b_apply($1, $2)`, [SHA('b'), mtechForm]);
check('with no prefix, placement or unique department name, they stay without a department',
  (await q(`select 1 from public.catalogue_course_departments cd join public.catalogue_courses cc on cc.id = cd.catalogue_id where cc.code like 'MEPP%'`)).length === 0
  && (await q(`select 1 from public.catalogue_courses where code like 'MEPP%'`)).length === 8);
const r2b = await read('S1', mtechForm.replace('UBA26HBP042', 'UBA25T0333'));
check('the next student with these courses finds them known', r2b.courses.every((c) => !c.learned));

// The form's own matricule must be exactly the student's.
const r3 = await read('S3', dipetForm);
check('a matricule that is only part of the printed one does not pass', r3.matricule_ok === false && r3.form_matricule === 'UBA25T0333');
await expectError('so it cannot register', () => as('S3', `select public.form_b_apply($1, $2)`, [SHA('c'), dipetForm]), 'form_b_not_yours');
await expectError('the reader stays private', () => as('S1', `select public.form_b_rows('x')`), 'permission denied');
done();
