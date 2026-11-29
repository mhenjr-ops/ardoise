import Link from "next/link";
import { AlertTriangle, CalendarClock } from "lucide-react";
import { requireInstitution } from "@/lib/session";
import { errorText, getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/messages-engage";
import { formatDateTime, isoToCameroonLocal } from "@/lib/format";
import { myDepartments, officeFlash, param, semesterChoice } from "@/lib/office";
import { Badge, Button, Card, CardHeader, Empty, Field, Flash, Input, Select } from "@/components/ui";
import { SemesterFilter } from "@/components/office/semester-filter";
import { deleteExam, saveExam } from "../office-actions";

type CourseRow = { course_id: string; code: string; title: string; department: string | null; students: number };
type Slot = {
  id: string;
  course_id: string;
  session: number;
  starts_at: string;
  ends_at: string;
  room: string | null;
  notes: string | null;
  invigilators: Array<{ user_id: string }>;
};
type Clash = { slot_a: string; slot_b: string; code_a: string; code_b: string; kind: "room" | "students"; students: number };
type Staff = { user_id: string; role: string; profile: { full_name: string } | { full_name: string }[] | null };

export default async function ExamsPage({ searchParams }: PageProps<"/admin/exams">) {
  const sp = await searchParams;
  const [{ supabase, institution, can, roles, memberships }, { t, locale }] = await Promise.all([requireInstitution(), getI18n()]);
  const e = t.office.exams;
  const office = can.manageStudents;
  const [{ semesters, semester }, departments] = await Promise.all([
    semesterChoice(supabase, institution.id, param(sp.semester)),
    myDepartments(supabase, institution.id, roles, memberships),
  ]);
  if (!semester) return <Empty>{t.office.noSemester}</Empty>;
  const departmentId = departments.find((d) => d.id === param(sp.department))?.id ?? null;
  const session = param(sp.session) === "2" ? 2 : 1;

  const [{ data: courseData }, { data: slotData }, { data: clashData }, { data: staffData }] = await Promise.all([
    supabase.rpc("marks_board", { p_institution: institution.id, p_semester: semester.id, p_department: departmentId }),
    supabase
      .from("exam_slots")
      .select("id, course_id, session, starts_at, ends_at, room, notes, invigilators:exam_invigilators(user_id)")
      .eq("semester_id", semester.id)
      .eq("session", session),
    supabase.rpc("exam_clashes", { p_semester: semester.id }),
    office
      ? supabase.from("memberships").select("user_id, role, profile:profiles(full_name)").eq("institution_id", institution.id).neq("role", "student")
      : Promise.resolve({ data: [] }),
  ]);
  const courses = (courseData ?? []) as CourseRow[];
  const slots = new Map(((slotData ?? []) as Slot[]).map((s) => [s.course_id, s]));
  const clashes = ((clashData ?? []) as Clash[]).filter((c) => [...slots.values()].some((s) => s.id === c.slot_a || s.id === c.slot_b));
  const clashing = new Set(clashes.flatMap((c) => [c.slot_a, c.slot_b]));
  const staffMap = new Map<string, string>();
  for (const s of (staffData ?? []) as Staff[]) {
    const name = (Array.isArray(s.profile) ? s.profile[0] : s.profile)?.full_name;
    if (name) staffMap.set(s.user_id, name);
  }
  const staff = [...staffMap.entries()].sort((a, b) => a[1].localeCompare(b[1], locale));
  const planned = courses.filter((c) => slots.has(c.course_id)).length;
  const q = new URLSearchParams({ semester: semester.id, session: String(session), ...(departmentId ? { department: departmentId } : {}) });
  const back = `/admin/exams?${q}`;

  return (
    <div className="space-y-5">
      <Flash error={errorText(t, param(sp.error))} ok={officeFlash(t, sp, fmt)} />
      <p className="max-w-3xl text-[15px] text-slate-600">{e.intro}</p>
      <div className="flex flex-wrap items-end gap-3">
        <SemesterFilter
          action="/admin/exams"
          semesters={semesters}
          semesterId={semester.id}
          departments={departments.length > 1 || office ? departments : undefined}
          departmentId={departmentId}
          hidden={{ session: String(session) }}
          labels={{ semester: t.office.semester, department: t.office.department, allDepartments: t.office.allDepartments, show: t.office.show }}
        />
        <nav className="flex gap-1">
          {[1, 2].map((s) => (
            <Link
              key={s}
              href={`/admin/exams?${new URLSearchParams({ semester: semester.id, session: String(s), ...(departmentId ? { department: departmentId } : {}) })}`}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold ${s === session ? "bg-ardoise text-chalk" : "text-slate-600 hover:bg-slate-900/5"}`}
            >
              {e.sessions[String(s) as "1" | "2"]}
            </Link>
          ))}
        </nav>
      </div>
      {!office ? <p className="text-sm text-slate-500">{e.readOnly}</p> : null}

      <Card>
        <CardHeader title={`${e.clashes} (${clashes.length})`} icon={<AlertTriangle size={16} aria-hidden />} />
        {clashes.length === 0 ? (
          <p className="px-5 py-3 text-sm text-slate-500">{e.noClashes}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {clashes.map((c) => (
              <li key={`${c.slot_a}-${c.slot_b}`} className="px-5 py-2.5 text-sm font-medium text-terracotta-700">
                {c.kind === "room" ? fmt(e.clashRoom, { a: c.code_a, b: c.code_b }) : fmt(e.clashStudents, { a: c.code_a, b: c.code_b, n: c.students })}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {courses.length === 0 ? (
        <Empty>{t.office.marks.empty}</Empty>
      ) : (
        <Card>
          <CardHeader title={`${e.title} · ${planned}/${courses.length}`} icon={<CalendarClock size={16} aria-hidden />} />
          <ul className="divide-y divide-slate-100">
            {courses.map((c) => {
              const slot = slots.get(c.course_id);
              const local = isoToCameroonLocal(slot?.starts_at);
              const day = local.slice(0, 10);
              const start = local.slice(11, 16);
              const end = isoToCameroonLocal(slot?.ends_at).slice(11, 16);
              const chosen = new Set((slot?.invigilators ?? []).map((i) => i.user_id));
              return (
                <li key={c.course_id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900">{c.code}</span>
                      <span className="ml-2 text-sm text-slate-600">{c.title}</span>
                      <span className="block text-xs text-slate-400">
                        {c.students} {t.office.students.toLowerCase()}
                        {c.department && !departmentId ? ` · ${c.department}` : ""}
                      </span>
                    </div>
                    <div className="text-right text-sm">
                      {slot ? (
                        <>
                          <span className={`font-semibold ${clashing.has(slot.id) ? "text-terracotta-600" : "text-slate-900"}`}>
                            {formatDateTime(locale, slot.starts_at)} – {end}
                          </span>
                          <span className="block text-slate-600">
                            {slot.room ?? "—"}
                            {chosen.size ? ` · ${[...chosen].map((u) => staffMap.get(u) ?? "").filter(Boolean).join(", ")}` : ""}
                          </span>
                        </>
                      ) : (
                        <Badge>{e.notPlanned}</Badge>
                      )}
                    </div>
                  </div>
                  {office ? (
                    <details className="mt-2">
                      <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700 [&::-webkit-details-marker]:hidden">
                        {slot ? e.update : e.plan}
                      </summary>
                      <form action={saveExam} className="mt-3 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[150px_110px_110px_1fr]">
                        <input type="hidden" name="course_id" value={c.course_id} />
                        <input type="hidden" name="session" value={session} />
                        <input type="hidden" name="back" value={back} />
                        <Field label={e.date}>
                          <Input type="date" name="day" required defaultValue={day} />
                        </Field>
                        <Field label={e.starts}>
                          <Input type="time" name="starts" required defaultValue={start || "08:00"} />
                        </Field>
                        <Field label={e.ends}>
                          <Input type="time" name="ends" required defaultValue={end || "11:00"} />
                        </Field>
                        <Field label={e.room}>
                          <Input name="room" defaultValue={slot?.room ?? ""} maxLength={80} />
                        </Field>
                        <div className="sm:col-span-2 lg:col-span-2">
                          <Field label={e.invigilators} hint={e.timezone}>
                            <Select name="invigilators" multiple defaultValue={[...chosen]} className="h-28 py-1">
                              {staff.map(([id, name]) => (
                                <option key={id} value={id}>
                                  {name}
                                </option>
                              ))}
                            </Select>
                          </Field>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-2">
                          <Field label={e.notes}>
                            <Input name="notes" defaultValue={slot?.notes ?? ""} maxLength={500} />
                          </Field>
                        </div>
                        <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
                          <Button type="submit" size="sm">
                            {slot ? e.update : e.plan}
                          </Button>
                        </div>
                      </form>
                      {slot ? (
                        <form action={deleteExam} className="mt-2">
                          <input type="hidden" name="slot_id" value={slot.id} />
                          <input type="hidden" name="back" value={back} />
                          <button type="submit" className="text-xs text-slate-400 hover:text-terracotta-600">
                            {e.remove}
                          </button>
                        </form>
                      ) : null}
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
