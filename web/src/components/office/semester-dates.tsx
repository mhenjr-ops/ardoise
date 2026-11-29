import { CalendarRange } from "lucide-react";
import { saveSemesterDates } from "@/app/(app)/admin/office-actions";
import { Button, Card, CardHeader, Field, Input } from "@/components/ui";
import type { SemesterOption } from "@/lib/office";

/** The office sets the marks deadline and the add/drop period of a semester. */
export function SemesterDates({
  semester,
  back,
  labels,
}: {
  semester: SemesterOption;
  back: string;
  labels: { title: string; marksDeadline: string; registrationOpens: string; registrationCloses: string; help: string; save: string };
}) {
  return (
    <Card>
      <CardHeader title={`${labels.title} · ${semester.label} ${semester.year}`} icon={<CalendarRange size={16} aria-hidden />} />
      <form action={saveSemesterDates} className="grid items-end gap-3 px-5 py-4 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <input type="hidden" name="semester_id" value={semester.id} />
        <input type="hidden" name="back" value={back} />
        <Field label={labels.marksDeadline}>
          <Input type="date" name="marks_deadline" defaultValue={semester.marks_deadline ?? ""} />
        </Field>
        <Field label={labels.registrationOpens}>
          <Input type="date" name="registration_opens" defaultValue={semester.registration_opens ?? ""} />
        </Field>
        <Field label={labels.registrationCloses}>
          <Input type="date" name="registration_closes" defaultValue={semester.registration_closes ?? ""} />
        </Field>
        <Button type="submit" variant="secondary">
          {labels.save}
        </Button>
        <p className="text-[13px] text-slate-500 sm:col-span-4">{labels.help}</p>
      </form>
    </Card>
  );
}
