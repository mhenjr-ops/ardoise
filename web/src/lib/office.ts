import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type SemesterOption = {
  id: string;
  label: string;
  year: string;
  yearId: string;
  current: boolean;
  marks_deadline: string | null;
  registration_opens: string | null;
  registration_closes: string | null;
};

type SemesterRow = {
  id: string;
  label: string;
  starts_on: string | null;
  academic_year_id: string;
  marks_deadline: string | null;
  registration_opens: string | null;
  registration_closes: string | null;
  academic_year: { label: string; is_current: boolean; starts_on: string | null } | { label: string; is_current: boolean; starts_on: string | null }[] | null;
};

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** The school's semesters, newest year first, and the one to show (?semester= or the current one). */
export async function semesterChoice(supabase: Supabase, institutionId: string, wanted: unknown) {
  const [{ data }, { data: current }] = await Promise.all([
    supabase
      .from("semesters")
      .select(
        "id, label, starts_on, academic_year_id, marks_deadline, registration_opens, registration_closes, academic_year:academic_years(label, is_current, starts_on)",
      )
      .eq("institution_id", institutionId),
    supabase.rpc("current_semester", { inst: institutionId }),
  ]);
  const rows = (data ?? []) as unknown as SemesterRow[];
  const semesters: SemesterOption[] = rows
    .map((s) => ({ s, y: one(s.academic_year) }))
    .sort(
      (a, b) =>
        (b.y?.starts_on ?? "").localeCompare(a.y?.starts_on ?? "") ||
        (a.s.starts_on ?? "").localeCompare(b.s.starts_on ?? "") ||
        a.s.label.localeCompare(b.s.label),
    )
    .map(({ s, y }) => ({
      id: s.id,
      label: s.label,
      year: y?.label ?? "",
      yearId: s.academic_year_id,
      current: s.id === current,
      marks_deadline: s.marks_deadline,
      registration_opens: s.registration_opens,
      registration_closes: s.registration_closes,
    }));
  const semester = semesters.find((s) => s.id === wanted) ?? semesters.find((s) => s.current) ?? semesters[0] ?? null;
  return { semesters, semester };
}

export type DepartmentOption = { id: string; name: string; faculty_id: string | null };

/** Departments the user can work on: all for the office, their faculty for a dean, their own for a head. */
export async function myDepartments(
  supabase: Supabase,
  institutionId: string,
  roles: string[],
  memberships: Array<{ role: string; faculty_id: string | null; department_id: string | null }>,
): Promise<DepartmentOption[]> {
  const { data } = await supabase.from("departments").select("id, name, faculty_id").eq("institution_id", institutionId).order("name");
  const all = (data ?? []) as DepartmentOption[];
  if (roles.some((r) => r === "owner" || r === "admin" || r === "registrar")) return all;
  const faculties = new Set(memberships.filter((m) => m.role === "dean" && m.faculty_id).map((m) => m.faculty_id));
  const heads = new Set(memberships.filter((m) => m.role === "hod" && m.department_id).map((m) => m.department_id));
  return all.filter((d) => heads.has(d.id) || (d.faculty_id && faculties.has(d.faculty_id)));
}

/** "?ok=…" / "?error=…" values as plain strings. */
export function param(v: string | string[] | undefined): string | null {
  return typeof v === "string" && v ? v : null;
}

/** A date input's value (YYYY-MM-DD) or null. */
export function dateValue(formData: FormData, key: string): string | null {
  const v = String(formData.get(key) ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** Only same-site paths under the admin area or a course come back from a form. */
export function backPath(formData: FormData, fallback: string): string {
  const v = String(formData.get("back") ?? "");
  return /^\/(admin|courses|notices)(\/[\w-]*)*(\?[\w=&%.-]*)?$/.test(v) ? v : fallback;
}

/** Adds ok/error (and any extra values) to a path that may already have a query. */
export function withFlash(path: string, key: "ok" | "error", value: string, extra: Record<string, string | number> = {}): string {
  const u = new URL(path, "http://ardoise.local");
  for (const k of ["ok", "error", "n"]) u.searchParams.delete(k);
  u.searchParams.set(key, value);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, String(v));
  return `${u.pathname}${u.search}${u.hash}`;
}

/** The confirmation line for the office pages' ?ok=… values. */
export function officeFlash(
  t: { common: { saved: string }; office: { marks: { done: string; reminded: string }; promotion: { done: string }; dept: { opened: string }; notices: { sent: string }; exams: { saved: string } } },
  sp: Record<string, string | string[] | undefined>,
  fill: (template: string, vars: Record<string, string | number>) => string,
): string | null {
  const ok = param(sp.ok);
  const n = Number(param(sp.n) ?? 0);
  switch (ok) {
    case null:
      return null;
    case "marks_submitted":
      return t.office.marks.done;
    case "reminded":
      return fill(t.office.marks.reminded, { n });
    case "promoted":
      return fill(t.office.promotion.done, {
        promoted: Number(param(sp.promoted) ?? 0),
        repeating: Number(param(sp.repeating) ?? 0),
        graduated: Number(param(sp.graduated) ?? 0),
        skipped: Number(param(sp.skipped) ?? 0),
      });
    case "opened":
      return t.office.dept.opened;
    case "sent":
      return fill(t.office.notices.sent, { n });
    case "exam":
      return t.office.exams.saved;
    default:
      return t.common.saved;
  }
}
