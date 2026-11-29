import Link from "next/link";
import { AlertTriangle, BookPlus, Megaphone, Users, X } from "lucide-react";
import { requireInstitution } from "@/lib/session";
import { errorText, getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/messages-engage";
import { formatScore } from "@/lib/format";
import { myDepartments, officeFlash, param, semesterChoice } from "@/lib/office";
import { Badge, Button, Card, CardHeader, Disclosure, Empty, Flash, Select, buttonClass } from "@/components/ui";
import { SemesterFilter } from "@/components/office/semester-filter";
import { assignTeacher, openDepartmentCourse, unassignTeacher } from "../office-actions";

type CourseRow = { course_id: string; code: string; title: string; students: number };
type Teacher = { course_id: string; user_id: string; role: string; profile: { full_name: string } | { full_name: string }[] | null };
type Load = { user_id: string; full_name: string; role: string; in_department: boolean; courses: number; credits: number; students: number; course_list: string };
type Risk = { student_id: string; full_name: string; matricule: string | null; course_id: string; code: string; reason: "attendance" | "continuous_assessment"; value: number };
type CatalogueRow = { id: string; code: string; title: string; level: number | null; credits: number | null; course_id: string | null; total: number };

export default async function DepartmentPage({ searchParams }: PageProps<"/admin/department">) {
  const sp = await searchParams;
  const [{ supabase, institution, roles, memberships }, { t, locale }] = await Promise.all([requireInstitution(), getI18n()]);
  const d = t.office.dept;
  const departments = await myDepartments(supabase, institution.id, roles, memberships);
  if (departments.length === 0) return <Empty>{t.admin.forbidden}</Empty>;
  const department = departments.find((x) => x.id === param(sp.department)) ?? departments[0];
  const { semesters, semester } = await semesterChoice(supabase, institution.id, param(sp.semester));
  if (!semester) return <Empty>{t.office.noSemester}</Empty>;
  // 1 or 2: the semester's place in its year, as the catalogue counts it.
  const semesterNo = Math.min(2, semesters.filter((s) => s.yearId === semester.yearId).findIndex((s) => s.id === semester.id) + 1) || 1;

  const [{ data: boardData }, { data: loadData }, { data: riskData }, { data: catData }] = await Promise.all([
    supabase.rpc("marks_board", { p_institution: institution.id, p_semester: semester.id, p_department: department.id }),
    supabase.rpc("department_workload", { p_department: department.id, p_semester: semester.id }),
    supabase.rpc("students_at_risk", { p_department: department.id, p_semester: semester.id }),
    semester.current
      ? supabase.rpc("catalogue_search", { p_institution: institution.id, p_department: department.id, p_semester: semesterNo, p_limit: 200 })
      : Promise.resolve({ data: [] }),
  ]);
  const courses = (boardData ?? []) as CourseRow[];
  const workload = (loadData ?? []) as Load[];
  const risks = (riskData ?? []) as Risk[];
  const toOpen = ((catData ?? []) as CatalogueRow[]).filter((c) => !c.course_id);
  const { data: tData } = courses.length
    ? await supabase
        .from("enrollments")
        .select("course_id, user_id, role, profile:profiles(full_name)")
        .in("course_id", courses.map((c) => c.course_id))
        .in("role", ["teacher", "ta"])
    : { data: [] };
  const teachers = (tData ?? []) as Teacher[];
  const candidates = workload.filter((w) => w.in_department);
  const q = new URLSearchParams({ department: department.id, semester: semester.id });
  const back = `/admin/department?${q}`;
  const nameOf = (p: Teacher["profile"]) => (Array.isArray(p) ? p[0] : p)?.full_name ?? "";

  return (
    <div className="space-y-5">
      <Flash error={errorText(t, param(sp.error))} ok={officeFlash(t, sp, fmt)} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SemesterFilter
          action="/admin/department"
          semesters={semesters}
          semesterId={semester.id}
          departments={departments}
          departmentId={department.id}
          labels={{ semester: t.office.semester, department: d.pick, show: t.office.show }}
        />
        <Link href={`/notices?scope=department:${department.id}`} className={buttonClass("secondary", "sm")}>
          <Megaphone size={14} aria-hidden />
          {t.office.notices.post}
        </Link>
      </div>

      <Card className="overflow-x-auto">
        <CardHeader title={`${d.courses} · ${department.name}`} icon={<Users size={16} aria-hidden />} />
        {courses.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">{d.noCourses}</p>
        ) : (
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                <th className="px-4 py-2.5 font-semibold">{t.office.course}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{d.students}</th>
                <th className="px-3 py-2.5 font-semibold">{t.office.lecturers}</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => {
                const mine = teachers.filter((x) => x.course_id === c.course_id);
                const free = candidates.filter((w) => !mine.some((m) => m.user_id === w.user_id));
                return (
                  <tr key={c.course_id} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-3">
                      <Link href={`/courses/${c.course_id}`} className="font-semibold text-slate-900 hover:text-brand-700">
                        {c.code}
                      </Link>
                      <span className="block max-w-72 text-[13px] text-slate-500">{c.title}</span>
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums">{c.students}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {mine.length === 0 ? <span className="text-xs font-semibold text-terracotta-600">{d.nobody}</span> : null}
                        {mine.map((m) => (
                          <form key={m.user_id} action={unassignTeacher} className="inline-flex">
                            <input type="hidden" name="course_id" value={c.course_id} />
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <input type="hidden" name="back" value={back} />
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-[12.5px] font-semibold text-brand-700 ring-1 ring-inset ring-brand-100 hover:bg-terracotta-50 hover:text-terracotta-600"
                              title={d.unassign}
                            >
                              {nameOf(m.profile)}
                              <X size={12} aria-label={d.unassign} />
                            </button>
                          </form>
                        ))}
                      </div>
                      {free.length ? (
                        <form action={assignTeacher} className="mt-2 flex gap-1.5">
                          <input type="hidden" name="course_id" value={c.course_id} />
                          <input type="hidden" name="back" value={back} />
                          <Select name="user_id" required defaultValue="" className="h-8 w-52 text-sm" aria-label={d.chooseLecturer}>
                            <option value="" disabled>
                              {d.chooseLecturer}
                            </option>
                            {free.map((w) => (
                              <option key={w.user_id} value={w.user_id}>
                                {w.full_name} ({w.courses})
                              </option>
                            ))}
                          </Select>
                          <Button type="submit" size="sm" variant="secondary">
                            {d.assign}
                          </Button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {semester.current ? (
        <Disclosure
          summary={
            <span className="flex items-center gap-2">
              <BookPlus size={16} aria-hidden />
              {d.open} ({toOpen.length})
            </span>
          }
        >
          <p className="mb-3 text-sm text-slate-500">{d.openHelp}</p>
          {toOpen.length === 0 ? (
            <p className="text-sm text-slate-500">{d.nothingToOpen}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {toOpen.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <span className="w-24 font-semibold text-slate-900">{c.code}</span>
                  <span className="min-w-0 flex-1 text-slate-700">{c.title}</span>
                  <span className="text-xs text-slate-400">{c.credits ? `${formatScore(locale, Number(c.credits))} cr` : ""}</span>
                  <form action={openDepartmentCourse}>
                    <input type="hidden" name="catalogue_id" value={c.id} />
                    <input type="hidden" name="back" value={back} />
                    <Button type="submit" size="sm" variant="secondary">
                      {d.openButton}
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </Disclosure>
      ) : null}

      <Card className="overflow-x-auto">
        <CardHeader title={d.workload} />
        {workload.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">—</p>
        ) : (
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                <th className="px-4 py-2.5 font-semibold">{t.common.name}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{d.courseCount}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{d.credits}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{d.students}</th>
                <th className="px-3 py-2.5 font-semibold">{t.office.course}</th>
              </tr>
            </thead>
            <tbody>
              {workload.map((w) => (
                <tr key={w.user_id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-slate-900">{w.full_name}</span>
                    {w.role === "hod" ? <span className="ml-2"><Badge tone="brand">{t.roles.hod}</Badge></span> : null}
                    {!w.in_department ? <span className="block text-xs text-slate-400">{d.outside}</span> : null}
                  </td>
                  <td className={`px-3 py-2.5 text-center tabular-nums ${w.courses === 0 ? "text-terracotta-600" : ""}`}>{w.courses}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{formatScore(locale, Number(w.credits))}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{w.students}</td>
                  <td className="px-3 py-2.5 text-slate-600">{w.course_list || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="overflow-x-auto">
        <CardHeader title={`${d.atRisk} (${new Set(risks.map((r) => r.student_id)).size})`} icon={<AlertTriangle size={16} aria-hidden />} />
        <p className="px-5 pt-3 text-[13px] text-slate-500">{d.atRiskHelp}</p>
        {risks.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">{d.noRisk}</p>
        ) : (
          <table className="mt-2 min-w-full text-sm">
            <tbody>
              {risks.map((r) => (
                <tr key={`${r.student_id}-${r.course_id}-${r.reason}`} className="border-t border-slate-100">
                  <td className="px-5 py-2.5">
                    <span className="font-medium text-slate-900">{r.full_name}</span>
                    {r.matricule ? <span className="num ml-2 text-xs text-slate-500">{r.matricule}</span> : null}
                  </td>
                  <td className="px-3 py-2.5">
                    <Link href={`/courses/${r.course_id}/${r.reason === "attendance" ? "attendance" : "grades"}`} className="font-semibold text-brand-700 hover:underline">
                      {r.code}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone="danger">{d.reasons[r.reason]}</Badge>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-terracotta-600">
                    {formatScore(locale, Number(r.value))} %
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
