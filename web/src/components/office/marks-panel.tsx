import { FileDown, Send } from "lucide-react";
import { submitMarks } from "@/app/(app)/admin/office-actions";
import { fmt } from "@/lib/i18n/messages-engage";
import type { Locale, Messages } from "@/lib/i18n/messages";
import { formatDate, formatDateTime } from "@/lib/format";
import { Badge, Button, Card, Input, buttonClass, type BadgeTone } from "@/components/ui";

export type MarksState = {
  status: "open" | "submitted" | "approved" | "returned";
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewer: string | null;
  note: string | null;
};

const tone: Record<MarksState["status"], BadgeTone> = { open: "neutral", submitted: "accent", approved: "success", returned: "danger" };

/** Where a course's marks are in the hand-in: the lecturer hands them in here. */
export function MarksPanel({
  courseId,
  state,
  canSubmit,
  missingCa,
  missingExam,
  deadline,
  t,
  locale,
}: {
  courseId: string;
  state: MarksState;
  canSubmit: boolean;
  missingCa: number;
  missingExam: number;
  deadline: string | null;
  t: Messages;
  locale: Locale;
}) {
  const m = t.office.marks;
  const open = state.status === "open" || state.status === "returned";
  return (
    <Card className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] font-bold text-slate-900">{m.panelTitle}</h2>
          <Badge tone={tone[state.status]}>{m.status[state.status]}</Badge>
        </div>
        <a href={`/courses/${courseId}/grades/mark-sheet`} className={buttonClass("secondary", "sm")}>
          <FileDown size={14} aria-hidden />
          {m.markSheet}
        </a>
      </div>
      <div className="mt-2 space-y-1 text-sm text-slate-600">
        {state.status === "open" ? <p>{m.panelOpen}</p> : null}
        {state.status === "submitted" && state.submitted_at ? <p>{fmt(m.submitted, { date: formatDateTime(locale, state.submitted_at) })}</p> : null}
        {state.status === "approved" && state.reviewed_at ? (
          <p>
            {fmt(m.approved, { date: formatDateTime(locale, state.reviewed_at), name: state.reviewer ?? "" })} {m.resitOpen}
          </p>
        ) : null}
        {state.status === "returned" && state.reviewed_at ? (
          <p className="font-medium text-terracotta-700">{fmt(m.returned, { date: formatDateTime(locale, state.reviewed_at), note: state.note ?? "" })}</p>
        ) : null}
        {open && deadline ? <p className="font-semibold text-slate-700">{fmt(m.deadline, { date: formatDate(locale, deadline) })}</p> : null}
        {open && missingCa > 0 ? <p className="text-terracotta-600">{fmt(m.missingCa, { n: missingCa })}</p> : null}
        {open && missingExam > 0 ? <p className="text-terracotta-600">{fmt(m.missingExam, { n: missingExam })}</p> : null}
      </div>
      {open && canSubmit ? (
        <form action={submitMarks} className="mt-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="course_id" value={courseId} />
          <input type="hidden" name="back" value={`/courses/${courseId}/grades`} />
          <Input name="note" maxLength={1000} placeholder={m.submitNote} className="h-9 min-w-0 flex-1 sm:max-w-md" />
          <Button type="submit" size="sm">
            <Send size={14} aria-hidden />
            {m.submit}
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
