import Link from "next/link";
import { requireInstitution } from "@/lib/session";
import { errorText, getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/messages-engage";
import { formatDate, formatScore } from "@/lib/format";
import { officeFlash, param, semesterChoice } from "@/lib/office";
import { Badge, Button, Card, Empty, Flash, Input, Select, type BadgeTone } from "@/components/ui";
import { SemesterFilter } from "@/components/office/semester-filter";
import { SemesterDates } from "@/components/office/semester-dates";
import { setStudentStatus } from "../office-actions";

type BoardRow = {
  programme_id: string;
  programme: string;
  department: string | null;
  level: string;
  placed: number;
  inactive: number;
  with_form_b: number;
  registered: number;
  no_courses: number;
  avg_courses: number | null;
  avg_credits: number | null;
};

type StudentRow = {
  enrollment_id: string;
  student_id: string;
  full_name: string;
  matricule: string | null;
  status: Status;
  status_note: string | null;
  courses: number;
  credits: number;
  registered: boolean;
  form_b_at: string | null;
};

type Status = "active" | "suspended" | "withdrawn" | "deferred" | "graduated";
const STATUSES: Status[] = ["active", "suspended", "withdrawn", "deferred", "graduated"];
const statusTone: Record<Status, BadgeTone> = { active: "success", suspended: "danger", withdrawn: "neutral", deferred: "accent", graduated: "brand" };

function windowOpen(opens: string | null, closes: string | null) {
  const today = new Date(Date.now() + 3600_000).toISOString().slice(0, 10); // Cameroon date
  return (!opens || today >= opens) && (!closes || today <= closes);
}

export default async function RegistrationPage({ searchParams }: PageProps<"/admin/registration">) {
  const sp = await searchParams;
  const [{ supabase, institution, can }, { t, locale }] = await Promise.all([requireInstitution(), getI18n()]);
  const { semesters, semester } = await semesterChoice(supabase, institution.id, param(sp.semester));
  if (!semester) return <Empty>{t.office.noSemester}</Empty>;
  const r = t.office.registration;
  const office = can.manageStudents;
  const programme = param(sp.programme);
  const level = param(sp.level);

  const { data, error } = await supabase.rpc("registration_board", { p_institution: institution.id, p_semester: semester.id });
  const board = (data ?? []) as BoardRow[];
  const open = windowOpen(semester.registration_opens, semester.registration_closes);
  const base = new URLSearchParams({ semester: semester.id });

  const selected = programme && level ? board.find((b) => b.programme_id === programme && b.level === level) : null;
  const students: StudentRow[] = selected
    ? (((await supabase.rpc("registration_students", { p_semester: semester.id, p_programme: programme, p_level: level })).data ?? []) as StudentRow[])
    : [];
  const back = selected ? `/admin/registration?${new URLSearchParams({ semester: semester.id, programme: programme!, level: level! })}` : `/admin/registration?${base}`;

  return (
    <div className="space-y-5">
      <Flash error={errorText(t, param(sp.error) ?? (error ? "generic" : null))} ok={officeFlash(t, sp, fmt)} />
      <p className="max-w-3xl text-[15px] text-slate-600">{r.intro}</p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SemesterFilter
          action="/admin/registration"
          semesters={semesters}
          semesterId={semester.id}
          labels={{ semester: t.office.semester, show: t.office.show }}
        />
        <div className="text-right text-sm">
          <Badge tone={open ? "success" : "danger"}>{open ? r.open : r.closed}</Badge>
          <span className="mt-1 block text-slate-500">
            {semester.registration_opens || semester.registration_closes
              ? fmt(r.window, {
                  from: semester.registration_opens ? formatDate(locale, semester.registration_opens) : "…",
                  to: semester.registration_closes ? formatDate(locale, semester.registration_closes) : "…",
                })
              : r.always}
          </span>
        </div>
      </div>
      {office ? <SemesterDates semester={semester} back={back} labels={{ ...t.office.dates, save: t.common.save }} /> : null}

      {selected ? (
        <Card className="overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 px-5 py-3.5">
            <div>
              <Link href={`/admin/registration?${base}`} className="text-sm text-brand-700 hover:underline">
                ← {r.back}
              </Link>
              <h2 className="text-[15px] font-bold text-slate-900">
                {selected.programme} · {selected.level}
              </h2>
            </div>
            <p className="max-w-sm text-xs text-slate-500">{r.inactiveHelp}</p>
          </div>
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                <th className="px-4 py-2.5 font-semibold">{t.lmd.student}</th>
                <th className="px-3 py-2.5 font-semibold">{r.matricule}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.courses}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.credits}</th>
                <th className="px-3 py-2.5 font-semibold">{r.formB}</th>
                <th className="px-3 py-2.5 font-semibold">{t.office.status}</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.enrollment_id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{s.full_name}</td>
                  <td className="num px-3 py-2.5 text-slate-600">{s.matricule ?? "—"}</td>
                  <td className={`px-3 py-2.5 text-center tabular-nums ${s.courses === 0 && s.status === "active" ? "font-semibold text-terracotta-600" : ""}`}>
                    {s.courses}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{formatScore(locale, Number(s.credits))}</td>
                  <td className="px-3 py-2.5 text-slate-600">{s.form_b_at ? formatDate(locale, s.form_b_at) : "—"}</td>
                  <td className="px-3 py-2.5">
                    {office ? (
                      <form action={setStudentStatus} className="flex flex-wrap items-center gap-1.5">
                        <input type="hidden" name="enrollment_id" value={s.enrollment_id} />
                        <input type="hidden" name="back" value={back} />
                        <Select name="status" defaultValue={s.status} className="h-8 w-32 text-sm" aria-label={t.office.status}>
                          {STATUSES.map((x) => (
                            <option key={x} value={x}>
                              {r.statuses[x]}
                            </option>
                          ))}
                        </Select>
                        <Input name="note" defaultValue={s.status_note ?? ""} placeholder={r.statusNote} maxLength={500} className="h-8 w-36 text-sm" />
                        <Button type="submit" size="sm" variant="secondary">
                          {r.change}
                        </Button>
                      </form>
                    ) : (
                      <>
                        <Badge tone={statusTone[s.status]}>{r.statuses[s.status]}</Badge>
                        {s.status_note ? <span className="mt-1 block text-xs text-slate-500">{s.status_note}</span> : null}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : board.length === 0 ? (
        <Empty>{r.empty}</Empty>
      ) : (
        <Card className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                <th className="px-4 py-2.5 font-semibold">{t.office.programme}</th>
                <th className="px-3 py-2.5 font-semibold">{t.office.level}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.placed}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.withFormB}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.noCourses}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.avgCourses}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.avgCredits}</th>
                <th className="px-3 py-2.5 text-center font-semibold">{r.inactive}</th>
              </tr>
            </thead>
            <tbody>
              {board.map((b) => (
                <tr key={`${b.programme_id}-${b.level}`} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/admin/registration?${new URLSearchParams({ semester: semester.id, programme: b.programme_id, level: b.level })}`}
                      className="font-semibold text-slate-900 hover:text-brand-700"
                    >
                      {b.programme}
                    </Link>
                    {b.department ? <span className="block text-xs text-slate-400">{b.department}</span> : null}
                  </td>
                  <td className="px-3 py-2.5">{b.level}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{b.placed}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {b.with_form_b}/{b.placed}
                  </td>
                  <td className={`px-3 py-2.5 text-center tabular-nums ${b.no_courses ? "font-semibold text-terracotta-600" : ""}`}>{b.no_courses}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{formatScore(locale, b.avg_courses === null ? null : Number(b.avg_courses))}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{formatScore(locale, b.avg_credits === null ? null : Number(b.avg_credits))}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums text-slate-500">{b.inactive}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
