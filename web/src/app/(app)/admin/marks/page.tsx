import Link from "next/link";
import { BellRing, Check, FileDown, RotateCcw, Undo2 } from "lucide-react";
import { requireInstitution } from "@/lib/session";
import { errorText, getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/messages-engage";
import { formatDate, formatDateTime } from "@/lib/format";
import { myDepartments, officeFlash, param, semesterChoice } from "@/lib/office";
import { Badge, Button, Card, Empty, Flash, Input, buttonClass, type BadgeTone } from "@/components/ui";
import { SemesterFilter } from "@/components/office/semester-filter";
import { SemesterDates } from "@/components/office/semester-dates";
import { approveMarks, remindMarks, reopenMarks, returnMarks } from "../office-actions";

type BoardRow = {
  course_id: string;
  code: string;
  title: string;
  department_id: string | null;
  department: string | null;
  teachers: string;
  students: number;
  ca_done: number;
  exam_done: number;
  has_exam: boolean;
  status: "open" | "submitted" | "approved" | "returned";
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer: string | null;
  note: string | null;
  late: boolean;
};

const tone: Record<BoardRow["status"], BadgeTone> = { open: "neutral", submitted: "accent", approved: "success", returned: "danger" };

export default async function MarksBoardPage({ searchParams }: PageProps<"/admin/marks">) {
  const sp = await searchParams;
  const [{ supabase, institution, can, roles, memberships }, { t, locale }] = await Promise.all([requireInstitution(), getI18n()]);
  const [{ semesters, semester }, departments] = await Promise.all([
    semesterChoice(supabase, institution.id, param(sp.semester)),
    myDepartments(supabase, institution.id, roles, memberships),
  ]);
  const departmentId = departments.find((d) => d.id === param(sp.department))?.id ?? null;
  if (!semester) return <Empty>{t.office.noSemester}</Empty>;

  const { data, error } = await supabase.rpc("marks_board", {
    p_institution: institution.id,
    p_semester: semester.id,
    p_department: departmentId,
  });
  const rows = (data ?? []) as BoardRow[];
  const office = can.manageStudents;
  const q = new URLSearchParams({ semester: semester.id, ...(departmentId ? { department: departmentId } : {}) });
  const back = `/admin/marks?${q}`;
  const count = (s: BoardRow["status"]) => rows.filter((r) => r.status === s).length;
  const m = t.office.marks;

  return (
    <div className="space-y-5">
      <Flash error={errorText(t, param(sp.error) ?? (error ? "generic" : null))} ok={officeFlash(t, sp, fmt)} />
      <p className="max-w-3xl text-[15px] text-slate-600">{m.intro}</p>
      <SemesterFilter
        action="/admin/marks"
        semesters={semesters}
        semesterId={semester.id}
        departments={departments.length > 1 || office ? departments : undefined}
        departmentId={departmentId}
        labels={{ semester: t.office.semester, department: t.office.department, allDepartments: t.office.allDepartments, show: t.office.show }}
      />
      {office ? (
        <SemesterDates semester={semester} back={back} labels={{ ...t.office.dates, save: t.common.save }} />
      ) : semester.marks_deadline ? (
        <p className="text-sm font-semibold text-slate-700">{fmt(m.deadline, { date: formatDate(locale, semester.marks_deadline) })}</p>
      ) : null}

      {rows.length === 0 ? (
        <Empty>{m.empty}</Empty>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            {fmt(m.summary, { approved: count("approved"), total: rows.length, submitted: count("submitted"), late: rows.filter((r) => r.late).length })}
          </p>
          <Card className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                  <th className="px-4 py-2.5 font-semibold">{t.office.course}</th>
                  <th className="px-3 py-2.5 font-semibold">{t.office.lecturers}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{t.office.students}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{m.ca}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{m.exam}</th>
                  <th className="px-3 py-2.5 font-semibold">{t.office.status}</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.course_id} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-3">
                      <Link href={`/courses/${r.course_id}/grades`} className="font-semibold text-slate-900 hover:text-brand-700">
                        {r.code}
                      </Link>
                      <span className="block max-w-64 text-[13px] text-slate-500">{r.title}</span>
                      {r.department && !departmentId ? <span className="block text-xs text-slate-400">{r.department}</span> : null}
                    </td>
                    <td className="max-w-48 px-3 py-3 text-slate-700">{r.teachers || "—"}</td>
                    <td className="px-3 py-3 text-center tabular-nums">{r.students}</td>
                    <td className={`px-3 py-3 text-center tabular-nums ${r.ca_done < r.students ? "text-terracotta-600" : "text-slate-700"}`}>
                      {r.ca_done}/{r.students}
                    </td>
                    <td className={`px-3 py-3 text-center tabular-nums ${r.has_exam && r.exam_done < r.students ? "text-terracotta-600" : "text-slate-700"}`}>
                      {r.has_exam ? `${r.exam_done}/${r.students}` : <span className="text-xs text-slate-400">{m.noExam}</span>}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={tone[r.status]}>{m.status[r.status]}</Badge>
                        {r.late ? <Badge tone="danger">{m.late}</Badge> : null}
                      </div>
                      <span className="mt-1 block text-xs text-slate-500">
                        {r.status === "submitted" && r.submitted_at ? formatDateTime(locale, r.submitted_at) : null}
                        {(r.status === "approved" || r.status === "returned") && r.reviewed_at
                          ? `${formatDateTime(locale, r.reviewed_at)}${r.reviewer ? ` ${fmt(m.reviewedBy, { name: r.reviewer })}` : ""}`
                          : null}
                      </span>
                      {r.note ? <span className="mt-1 block max-w-56 text-xs italic text-slate-600">“{r.note}”</span> : null}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-end gap-2">
                        {r.status === "submitted" ? (
                          <>
                            <form action={approveMarks}>
                              <input type="hidden" name="course_id" value={r.course_id} />
                              <input type="hidden" name="back" value={back} />
                              <Button type="submit" size="sm">
                                <Check size={14} aria-hidden />
                                {m.approve}
                              </Button>
                            </form>
                            <details className="text-right">
                              <summary className="cursor-pointer list-none text-xs font-semibold text-terracotta-600 [&::-webkit-details-marker]:hidden">
                                <Undo2 size={12} className="mr-1 inline" aria-hidden />
                                {m.return}
                              </summary>
                              <form action={returnMarks} className="mt-2 flex gap-1.5">
                                <input type="hidden" name="course_id" value={r.course_id} />
                                <input type="hidden" name="back" value={back} />
                                <Input name="note" required minLength={3} placeholder={m.returnNote} className="h-8 w-48 text-sm" />
                                <Button type="submit" size="sm" variant="danger">
                                  {m.return}
                                </Button>
                              </form>
                            </details>
                          </>
                        ) : null}
                        {r.status === "open" || r.status === "returned" ? (
                          <form action={remindMarks}>
                            <input type="hidden" name="course_id" value={r.course_id} />
                            <input type="hidden" name="back" value={back} />
                            <Button type="submit" size="sm" variant="secondary">
                              <BellRing size={14} aria-hidden />
                              {m.remind}
                            </Button>
                          </form>
                        ) : null}
                        {r.status === "approved" && office ? (
                          <details className="text-right">
                            <summary className="cursor-pointer list-none text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                              <RotateCcw size={12} className="mr-1 inline" aria-hidden />
                              {m.reopen}
                            </summary>
                            <form action={reopenMarks} className="mt-2 flex gap-1.5">
                              <input type="hidden" name="course_id" value={r.course_id} />
                              <input type="hidden" name="back" value={back} />
                              <Input name="note" required minLength={3} placeholder={m.reopenNote} className="h-8 w-48 text-sm" />
                              <Button type="submit" size="sm" variant="secondary">
                                {m.reopen}
                              </Button>
                            </form>
                          </details>
                        ) : null}
                        <a href={`/courses/${r.course_id}/grades/mark-sheet`} className={buttonClass("ghost", "sm")} title={m.markSheet}>
                          <FileDown size={14} aria-hidden />
                          PDF
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
