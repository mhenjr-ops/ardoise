import { CatalogueFilterForm } from "@/components/catalogue/filter-form";
import { Field, Select } from "@/components/ui";
import type { DepartmentOption, SemesterOption } from "@/lib/office";

/** Semester (and optionally department) pickers that apply as soon as they change. */
export function SemesterFilter({
  action,
  semesters,
  semesterId,
  labels,
  departments,
  departmentId,
  hidden = {},
}: {
  action: string;
  semesters: SemesterOption[];
  semesterId: string | null;
  labels: { semester: string; department?: string; allDepartments?: string; show: string };
  departments?: DepartmentOption[];
  departmentId?: string | null;
  hidden?: Record<string, string>;
}) {
  return (
    <CatalogueFilterForm action={action}>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Field label={labels.semester}>
        <Select name="semester" defaultValue={semesterId ?? ""} className="min-w-56">
          {semesters.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} · {s.year}
            </option>
          ))}
        </Select>
      </Field>
      {departments ? (
        <Field label={labels.department}>
          <Select name="department" defaultValue={departmentId ?? ""} className="min-w-56">
            {labels.allDepartments ? <option value="">{labels.allDepartments}</option> : null}
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <noscript>
        <button type="submit" className="h-10 rounded-[10px] border border-slate-300 px-3 text-sm">
          {labels.show}
        </button>
      </noscript>
    </CatalogueFilterForm>
  );
}
