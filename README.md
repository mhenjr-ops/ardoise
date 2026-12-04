# Ardoise

A learning platform for Cameroonian universities, in the spirit of Canvas and Blackboard: a **web app** (Next.js), a **phone app** (Expo, Android first) and one **Supabase** backend. French and English, LMD marks out of 20, phone-photo submissions, and the full LMD chain from a teacher's mark to a signed transcript.

**Live demo:** https://ardoise-pi.vercel.app (one-tap demo accounts on the sign-in page) · phone app in the browser: https://ardoise-pi.vercel.app/app

```
ardoise-lms/
├── supabase/
│   ├── migrations/   # run in filename order
│   ├── seed/         # demo.sql, demo-engage.sql, demo-roles.sql; uba.sql + uba-demo.sql + uba-civil-demo.sql + uba-office-demo.sql (University of Bamenda); prospects.sql (14 universities in preparation)
│   └── tests/        # 331 security and behaviour checks on a real Postgres engine (PGlite)
├── web/              # Next.js 16 web app (all roles); serves the phone preview at /app
└── mobile/           # Expo SDK 58 phone app (students and teachers)
```

## What's in it

**Teaching**
- Course home with what's next, syllabus, modules, pages, files, announcements.
- Assignments (text, file or phone photo), quizzes from question banks (six question types, time limits, attempts, autosave that survives a dropped connection), rubrics.
- **SpeedGrader** on the web and grading on the phone: one student after another, typed mark or rubric, comments.
- Gradebook with a student **what-if** calculator; course dashboard (submission rates, averages, students at risk).

**School life**
- Calendar and weekly timetable (classes, exams, office hours, holidays) in Cameroon time.
- Inbox between students, teachers and the registrar's office; course discussions with pinned and closed topics.
- Notifications for announcements, new work, marks, hand-ins, messages, replies and results.
- **Attendance by code**: the teacher shows a 6-digit code, students check in from their phones; late and excused statuses; attendance matrix per course.

**LMD and the registrar's office** (Admin)
- Faculties, departments, programmes, years, semesters, teaching units (UE) with credits; courses attached to UEs with coefficients.
- Grading rules per school; **deliberations** (compute → jury bonuses → lock → publish), official minutes (PV) PDF, **transcripts** with a QR code anyone can check at `/verify/<code>`.
- Institution overview for admins.
- **Marks hand-in** (Admin → Marks): the lecturer hands in a course's marks from its gradebook; the head of department approves or sends them back with a reason; approved marks are locked (resit marks stay open, the registrar can correct or reopen). The registrar sets a marks deadline per semester; late courses are flagged and lecturers can be reminded. Each course prints a **mark sheet** (PDF, matricules, CA, exam, mark, signature lines).
- **Results for deans and heads**: they read the deliberations and PVs of the programmes they oversee. **Resit session**: a second deliberation per semester once the main one is published (resit marks count only there), with an optional cap on the mark a resit gives. Programmes without teaching units (UBa) deliberate **course by course**, with the catalogue's credits.
- **Registration board** (Admin → Registration): per programme and level, students placed, Form Bs handed in, students with no course, average courses and credits; the add/drop period (Form B and dropping close outside it); a status per student (active, suspended, withdrawn, deferred, graduated) — inactive students stop joining courses.
- **Moving up a year** (Admin → Next year): from the year's published results (the last session of each semester), admitted students move to the next level, others repeat, final-year students graduate; preview first, then one click.
- **My department** (heads and deans): put lecturers on courses or take them off, open catalogue courses for the semester, lecturer workload (courses, credits, students) and students at risk (attendance under 75 %, CA under half). Heads edit only their department's catalogue entries; imports stay with the office.
- **Exam timetable** (Admin → Exams): a date, room and invigilators per course and session; it goes on the course calendar (and the invigilators' calendars) and flags clashes (shared students or the same room).
- **Notices**: the office to the whole university, deans to their faculty, heads to their department or a programme's level; to students, staff or both, with a notification and a card on the home page.

**Phone app**: home with stats and check-in, calendar, inbox, results, notifications, course modules, assignments with photo submission, quizzes, discussions, attendance (teachers run roll call), grading, and Form B registration (pick the PDF, check, join).

## Roles and joining

- **The Ardoise team accounts are the master view**: the home is every university with three numbers (students signed up out of those on the list, staff, users) and Ardoise-wide totals (universities, students, users). Each university has its own page there (who runs it, structure, calendar, requests; teaching units folded away until the school uses Ardoise for official results). **Requests** gathers what universities ask and demo requests, waiting and done. **Team** is a chart: who does what and who reports to whom, with people invited but not joined yet already in their place. The owner adds people with a one-use link (title and manager set up front), and can change anyone's title or manager (no loops; removing someone moves their people up a level). Each person has their own login and sees everything. **Messages**: one conversation for the whole team and one-to-one conversations that only the two people can read, with unread counts in the sidebar. Team accounts are never members of a university, and the database refuses it both ways.
- **Schools are created by the Ardoise team only**, from the Ardoise console (`/platform`), usually after a request from `/request-demo`. Creating a school gives a one-time link for its owner. The sign-in page is the same for everyone (like Blackboard or Canvas, no school or role to choose); the one-tap demo accounts live on `/demo`.
- **Seven roles**, each with its own home page:

| Role | Can do |
| --- | --- |
| Owner | Everything in the school, including naming administrators and reopening a locked deliberation |
| Administrator | School structure, courses, staff; reads every course |
| Registrar | Student list, enrolments, grading rules, deliberations, transcripts; reads every course |
| Dean | Reads the courses and results of their faculty; names heads of department and teachers there |
| Head of department | Reads their department's courses and results, approves its marks, assigns lecturers, opens courses, posts notices |
| Teacher | Their own courses (any number of them; a course can have several teachers) |
| Student | Their own courses and results |

- **The Ardoise team sets up each school's structure** (faculties, schools and institutes, departments, programmes including HND, academic years and semesters, teaching units) from the console, by pasting a list (`# faculty`, `## school`, `- department`, `-- programme`; WhatsApp lists work too) and editing in place. Schools see it read-only under Admin → Structure and write to the Ardoise team from Admin → Requests (with the history of each request); requests land in the team's Requests page.
- **The administrator's pages stay light at any size**: the Overview is counts only; Courses and Staff are searched, filtered and paged by the database (50 courses, 30 people at a time); no course list or course calendar for office roles.
- **Courses and students come from one Excel upload** (Admin → Upload; template with a Courses sheet and a Students sheet, or the portal's own export, French or English column names). Courses get their department and level; a code exists once per semester. Each student's course registrations enrol them automatically, now or as soon as they sign up, and their programme and level fill the programme enrolment used for official results (no separate enrolment step). Large files go up in batches of 1,000 with a progress bar (5,000+ students is fine).
- **Lecturers see their class list straight away**: everyone enrolled, with matricules, plus the students on the registrar's list who haven't created their account yet (they join on their own when they do).
- **Lecturers add the courses they teach** ("Add a course I teach" on their dashboard): they search the semester's list and join a course in one click. Two lecturers on the same code share one course. The head of the course's department and its other lecturers are notified, and the head can remove anyone from it.
- **Staff join with an invitation link** (Admin → Staff): one use, 30 days, optionally tied to an email; copy it or send it on WhatsApp. Someone who creates their account from the link is in the school as soon as they confirm their email.
- **Students join on their own**, from their university's link (e.g. `/join/uba`, shared by the registrar from Admin → Students) or by picking their university from the list: matricule, name, email, password. After confirming their email they land in their courses, and from then on sign in with the matricule (or the email) on the one sign-in page; Ardoise knows their school and role. The registrar uploads the list (Admin → Upload). If a student signs up before the list is imported, their account links itself at the next import. If a matricule is already taken, the student reports it and the registrar decides after checking ID.

## How results are computed

- **Course mark** = mix of components (CC, TP, exam), each the weighted average of its assignments scaled to /20. A missing mark counts as 0 within a component; a student with no mark at all in a course is *absent*. Work with weight 0 (practice) doesn't count. In the resit session, a graded resit replaces the exam, or the better of the two is kept, per the school's rule; an optional cap limits the mark a resit can give (the first-session mark stands when higher).
- **UE mark** = average of its courses weighted by coefficient, plus any jury bonus (capped by the rule).
- **Semester average** = UE marks weighted by credits.
- **Compensation**: when the semester average reaches the pass mark, failed UEs at or above the elimination mark count as validated.
- **Decision**: *Admis*, *Admis par compensation*, *Ajourné (rattrapage)*, or *Incomplet* when a mark is missing.

The defaults (pass 10/20, compensation on, CC 30 / TP 20 / exam 50, jury bonus up to 1 point) are only defaults. **Set them to each school's written regulations before the first real deliberation.**

## 1. Supabase

1. Create a project at supabase.com.
2. **SQL Editor**: run every file in `supabase/migrations/` in filename order (or `supabase link` then `supabase db push`).
3. Optional demo data: run `supabase/seed/demo.sql`, then `supabase/seed/demo-engage.sql`, then `supabase/seed/demo-roles.sql`. For presentations, `supabase/seed/uba.sql` loads the University of Bamenda's faculties, schools, departments and programmes, and `supabase/seed/uba-demo.sql` adds the university's administrator, a lecturer teaching in three departments and a student with a full load (with classmates, timetable and first week of work). It needs the password for those three accounts first, so it is never in the repository: `select set_config('ardoise.demo_password', '…', false);` then run the file. `supabase/seed/uba-civil-demo.sql` (after the catalogue and Form B migrations) adds a NAHPI Civil Engineering Level 200 class: the real first-semester load (12 courses, 35 credits), ten lecturers, a timetable and CA and exam marks; its sign-in accounts (g.tabe, r.fon and e.tita @demo.ardoise.cm) take admin.uba's password. `supabase/seed/uba-office-demo.sql` (after the office tools migration) adds the office side: a head of Civil Engineering (hod.civil) and a registrar (registrar.uba), both with e.tita's password, marks at each step of the hand-in, the semester's dates, an exam timetable with one clash, attendance that puts a student at risk, and two notices. `supabase/seed/prospects.sql` prepares 14 more universities as private prospects (structure only, taken from public sources and marked to check): the Ardoise team opens each one from its console page once it signs.
4. Give the Ardoise team access to the console: sign up once on the web app, then in the SQL Editor run `insert into public.platform_admins (user_id) select id from auth.users where email = 'you@example.com';`
5. **Authentication → URL Configuration**: Site URL = your web address (e.g. `https://ardoise-pi.vercel.app`); add `<site>/**` to Redirect URLs. Without this, sign-up and password emails point to localhost.
6. **Emails**: the built-in sender is for testing only (a handful of emails an hour, often spam). Before real students sign up, follow `supabase/templates/README.md`: your own sender (SMTP), a higher hourly limit, and Ardoise's bilingual templates, whose links work on any device.
7. **Two-step login** (authenticator-app codes) is on by default on Supabase projects; nothing to switch on. It is required, by the database, for the Ardoise team, owners, administrators and registrars (demo accounts excepted). Lost phone: in the SQL Editor, `delete from auth.mfa_factors where user_id = (select id from auth.users where email = '…');` then the person sets it up again.
8. **Google sign-in** (optional): create an OAuth client in Google Cloud (type "Web application", authorised redirect URI `https://<project>.supabase.co/auth/v1/callback`), then **Authentication → Sign In / Providers → Google**: paste the client ID and secret and switch it on. The "Continue with Google" button appears on its own within 5 minutes.
9. Copy the project URL and publishable (or anon) key from **Settings → API**.

## 2. Web app

```bash
cd ardoise-lms/web
npm install
cp .env.example .env.local     # Supabase URL + key; NEXT_PUBLIC_SITE_URL once deployed; DEMO_LOGINS=on for demos
npm run dev                    # http://localhost:3000
```

Deploy on Vercel with **Root Directory** `web` and the same environment variables. `DEMO_LOGINS=on` shows one-tap demo accounts; leave it off for real schools.

Demo school link `/join/isdy`; demo accounts on `/demo`. Demo accounts (password `Ardoise2026!`): `admin@demo.ardoise.cm` (owner), `scolarite@demo.ardoise.cm` (registrar), `hod.info@demo.ardoise.cm` (head of Informatique), `j.mbarga@demo.ardoise.cm` (teacher, INF101), `brenda@demo.ardoise.cm` (student, also signs in as `ISDY26A001`), `cedric@demo.ardoise.cm`, `yannick@demo.ardoise.cm` (students). On the student list, `ISDY26A006` (NGONO Esther), `ISDY26A007` (TABI Marc) and `ISDY26A008` (BIH Ruth) haven't signed up yet.

**Things to try with the demo**
- Teacher → INF101 → *TP 3 — Fonctions* → grade the three waiting hand-ins with the rubric.
- Teacher → INF101 → Attendance → start roll call; as Brenda, type the code on the phone app's home screen.
- Admin → Deliberations → new: *Licence Informatique*, *S1 · 2026-2027*, level *L1* → lock → publish → PV → transcripts. Then as Cédric → Results → scan the transcript's QR code.
- Brenda → INF101 → *Quiz 1 — Bases de Python*.
- Sign in with matricule `ISDY26A001` instead of an email.
- Open `/join/isdy`, create a student account with matricule `ISDY26A006` and the name Esther Ngono: after the confirmation email it lands straight in her three courses.
- Owner → Admin → Staff → invite a teacher for Informatique → open the link in another browser.
- Head of department → a course → Grades: read-only, with export.

## 3. Phone app

```bash
cd ardoise-lms/mobile
npm install
cp .env.example .env           # same Supabase URL + key; EXPO_PUBLIC_WEB_URL; EXPO_PUBLIC_DEMO=on for demos
npx expo start                 # scan with Expo Go
```

**Browser preview** (what runs at `/app`): `./scripts/export-web.sh` with the same `EXPO_PUBLIC_*` values builds the app for the browser and copies it to `web/public/app`; commit and deploy the web app.

The app is for students and lecturers: sign in with email or matricule, sign up with university and matricule, forgot password (opens the web page), the two-step code for accounts that have it on. Office and Ardoise team accounts are told to use the website.

**Bot check:** sign-in, sign-up, resend and the demo buttons pass a Cloudflare Turnstile token. The app gets it from `WEB_URL/app-check`, our own page, shown in a small web view (an iframe in the browser preview). It stays invisible unless Cloudflare wants a tick.

**Draft transcript:** any student registered in a programme downloads `/api/transcripts/draft`: their year, semester by semester, computed from their marks so far with the deliberation engine (the jury's published result where there is one), stamped PROVISOIRE / DRAFT on every page and never verifiable. Each university can have its own layout (console → university → Status → Transcript layout, Ardoise team only): `standard`, or `uba` (the University of Bamenda's bilingual letterhead and crest, marks /100, letter grades, GP/WP, GPA on 4, grade system and classes; `web/src/lib/transcripts/uba.ts`). A new university layout is a new file there plus a value in `institutions.transcript_template`. Website: Results page. App: Results tab (downloads with the app's session, then the share sheet).

**Crash reports and updates:** a JavaScript error that would close the app shows an error screen instead and is sent to Alerts (`report_app_error`). `expo-updates` is on (`runtimeVersion` follows the app version): after a build, JavaScript-only fixes ship with `npx eas-cli@latest update --channel preview --environment preview --message "…"`; bump `version` in `app.json` whenever a native module changes.

**Push notifications:** every in-app notification also goes to the person's phones, unless they muted that kind (Notifications → Phone alerts). The database sends them itself through Expo's push service (`pg_net`, migration `20261208000000_push.sql`) and forgets phones Expo no longer knows. They need a real build (not Expo Go) and, for Android:
1. `npx eas-cli@latest init` in `mobile/` (writes the project ID into `app.json`).
2. A Firebase project with an Android app `cm.ardoise.app`: put its `google-services.json` in `mobile/` (public identifiers, safe to commit; `app.config.js` picks it up).
3. Firebase → Settings → Service accounts → generate a private key, and upload it on expo.dev → Project → Credentials → Android → FCM V1 service account key. Never commit that key.

**Google Play** (settings in `eas.json`; versions are counted by Expo):
1. Accounts: an Expo account, and a Google Play developer account ($25, once). In Play Console, **Create app** with package `cm.ardoise.app`.
2. The app's public settings, once per environment: `npx eas-cli@latest env:create --environment production --visibility plaintext --name EXPO_PUBLIC_SUPABASE_URL --value …` (same for `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `EXPO_PUBLIC_WEB_URL`; `--environment preview` for test builds).
3. A test build to install on phones: `npx eas-cli@latest build -p android --profile preview` (an APK link to share).
4. The store build and upload: `npx eas-cli@latest build -p android --profile production`, then `npx eas-cli@latest submit -p android --profile production` (needs a Google service-account key, added once with `npx eas-cli@latest credentials`). It lands as a draft on the internal testing track; promote it in Play Console.

## Checks

| Check | Result |
| --- | --- |
| `supabase/tests`: `npm install && npm test` (all migrations and the seeds on PGlite) | 665 checks pass: Form B as the portal prints it (lines, titles, credits against the total, exact matricule, the catalogue learning new courses and their department), marks hand-in (who hands in and approves, locks, resit marks open, reopening, deadline, reminders), results for heads by programme, resit sessions, the add/drop period and student status, moving up a year, assigning lecturers, workload, students at risk, notices (who sees what), catalogue editing by department, exam timetable (calendar, invigilators, clashes), the UBa office demo, course catalogue (import, adding by hand, lecturers claiming, students joining by department and year, dropping), Form B (own matricule, this year, one semester per form, one file one account, registrations), course-by-course draft transcripts, the UBa Civil Engineering class, transcript layouts (Ardoise team only), draft transcripts (own marks only, published work only, official result where published), phone pushes (wording, mutes, batches of 100, forgotten phones, never blocking a post), the master account, its team chart and team messages, searched admin lists, programme enrolment from the upload, school isolation, role powers and oversight, structure set up by the Ardoise team, change requests, courses from the registrar's file, lecturers adding their courses, invitations, matricule claims and sign-in, student-list import, answer keys hidden, quiz marking, locked deliberations, transcript verification, inbox and discussion permissions, attendance codes and rate limits, no backdated posts, function lock-down |
| `web`: `npm test` (LMD engine incl. resit cap, student-list, structure-list and course-catalogue parsers, Excel template) | 41 tests pass |
| `web`: `npx tsc --noEmit`, `npm run lint`, `npm run build` | clean |
| `mobile`: `npx tsc --noEmit`, `npx expo lint`, `npx expo export` (Android and web) | clean |
| Live demo (Supabase + Vercel) | web checked as owner, registrar, head of department, teacher, student (email and matricule sign-in), Ardoise console and invitation links; phone preview checked as student and teacher |

Not yet done: a run on a physical Android phone.

## Known limits

- Jury bonuses need teaching units: course-by-course deliberations (no UEs) have none.
- Notifications are in-app and phone pushes; SMS and WhatsApp come next.
- Multiple-choice questions are all-or-nothing; editing an answer key doesn't re-mark past attempts.
- PDFs use the standard Latin-1 fonts: French accents work, other scripts are replaced.
- Student-list import takes Excel/CSV from any registration system. Students can also upload their Form B (University of Bamenda), one per semester, as a PDF printed from the portal: it registers that semester's courses only. The reader was checked against two real Form Bs (DIPET II and M-Tech, Dec 2026): it reads each line's code, title and credits, checks the printed matricule exactly and the credits against the form's total. It reads text only (no photos or scans yet).
- **The catalogue learns from Form Bs**: a course on a student's form that the catalogue doesn't have yet is added with the form's title and credits, marked "Added from a Form B" for the office to check. It gets no year, so nobody joins it automatically by department and year; students join it through their Form B once a lecturer opens it.
- Students join a course automatically by department and year only when the catalogue links the course to their department; shared and general courses (maths, physics, languages) come from the Form B or the registrar's file.
- Two-step login uses authenticator apps; SMS codes and backup codes come next. A lost phone is reset by the Ardoise team in the database.
- Still to come: mobile-money billing, iOS build, offline course downloads.

## Decisions

- Look: "Terroir" — slate, chalk, ochre and terracotta, Alegreya and Alegreya Sans, Ndop-inspired patterns. Fonts ship with the apps (no font CDN on slow connections).
- Next.js 16 **Cache Components is off** (every page reads the session).
- Phone photos compressed before upload; 10 MB file cap; dates in Cameroon time (WAT).
- Posts, messages and hand-ins are timestamped by the database, not the client.
- **Data protection (Law No. 2024/017)**: get local counsel on hosting region and prior authorisation before the first pilot.
