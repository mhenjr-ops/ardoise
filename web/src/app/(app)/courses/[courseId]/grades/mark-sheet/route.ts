import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getI18n } from "@/lib/i18n/server";
import { formatDate } from "@/lib/format";
import { fetchAll } from "@/lib/fetch-all";
import { courseMark, toPolicy, type EngineAssignment, type EngineCourse } from "@/lib/lmd";
import { buildMarkSheetPdf } from "@/lib/pdf";

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

type CourseRow = {
  id: string;
  institution_id: string;
  code: string;
  title: string;
  component_weights: Record<string, number> | null;
  department: { name: string } | { name: string }[] | null;
  catalogue: { credits: number | null } | { credits: number | null }[] | null;
  semester: { label: string; academic_year: { label: string } | { label: string }[] | null } | { label: string; academic_year: { label: string } | { label: string }[] | null }[] | null;
};

/** The course's mark sheet: one line per student with CA, exam and course mark, to sign. */
export async function GET(_request: Request, { params }: RouteContext<"/courses/[courseId]/grades/mark-sheet">) {
  const { courseId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });

  const [{ data: isStaff }, { data: oversees }] = await Promise.all([
    supabase.rpc("is_course_staff", { course: courseId }),
    supabase.rpc("can_oversee_course", { course: courseId }),
  ]);
  if (isStaff !== true && oversees !== true) return new NextResponse("Forbidden", { status: 403 });

  const { data: courseData } = await supabase
    .from("courses")
    .select(
      "id, institution_id, code, title, component_weights, department:departments(name), catalogue:catalogue_courses(credits), semester:semesters(label, academic_year:academic_years(label))",
    )
    .eq("id", courseId)
    .maybeSingle();
  const course = courseData as CourseRow | null;
  if (!course) return new NextResponse("Not found", { status: 404 });

  const [{ t, locale }, { data: inst }, { data: policyRow }, { data: aData }, people, { data: mats }, { data: marks }] = await Promise.all([
    getI18n(),
    supabase.from("institutions").select("name").eq("id", course.institution_id).single(),
    supabase.from("grading_policies").select("*").eq("institution_id", course.institution_id).maybeSingle(),
    supabase.from("assignments").select("id, course_id, component, weight, points_possible").eq("course_id", courseId).eq("published", true),
    fetchAll<{ user_id: string; role: string; profile: { full_name: string; email: string } | { full_name: string; email: string }[] | null }>((from, to) =>
      supabase.from("enrollments").select("user_id, role, profile:profiles(full_name, email)").eq("course_id", courseId).order("user_id").range(from, to),
    ),
    supabase.rpc("course_matricules", { p_course: courseId }),
    supabase.from("course_marks").select("status").eq("course_id", courseId).maybeSingle(),
  ]);
  const grades = await fetchAll<{ assignment_id: string; student_id: string; score: number | null }>((from, to) =>
    supabase.from("grades").select("assignment_id, student_id, score").eq("course_id", courseId).order("id").range(from, to),
  );

  const policy = toPolicy(policyRow);
  const assignments = ((aData ?? []) as EngineAssignment[]).map((a) => ({ ...a, weight: Number(a.weight), points_possible: Number(a.points_possible) }));
  const engineCourse: EngineCourse = {
    id: course.id,
    code: course.code,
    title: course.title,
    teaching_unit_id: null,
    coefficient: 1,
    component_weights: course.component_weights,
  };
  const matricule = new Map(((mats ?? []) as Array<{ user_id: string; matricule: string }>).map((m) => [m.user_id, m.matricule]));
  const nameOf = (p: { full_name: string; email: string } | null) => p?.full_name || p?.email || "";
  const students = people.filter((p) => p.role === "student");
  const lecturers = people
    .filter((p) => p.role === "teacher")
    .map((p) => nameOf(one(p.profile)))
    .filter(Boolean)
    .join(", ");

  const rows = students
    .map((p) => {
      const mine = new Map(grades.filter((g) => g.student_id === p.user_id).map((g) => [g.assignment_id, g.score === null ? null : Number(g.score)]));
      const r = courseMark(engineCourse, assignments, mine, policy);
      return { matricule: matricule.get(p.user_id) ?? "", name: nameOf(one(p.profile)), cc: r.components.cc, tp: r.components.tp, exam: r.components.exam, mark: r.mark };
    })
    .sort((a, b) => (a.matricule || "~").localeCompare(b.matricule || "~") || a.name.localeCompare(b.name, locale));

  const semester = one(course.semester);
  const status = (marks as { status: "submitted" | "approved" | "returned" } | null)?.status ?? "open";
  const pdf = await buildMarkSheetPdf({
    t,
    locale,
    institution: inst?.name ?? "",
    course: {
      code: course.code,
      title: course.title,
      department: one(course.department)?.name ?? null,
      credits: one(course.catalogue)?.credits === null || one(course.catalogue)?.credits === undefined ? null : Number(one(course.catalogue)?.credits),
    },
    semester: semester?.label ?? "",
    year: one(semester?.academic_year)?.label ?? "",
    lecturers,
    status: t.office.marks.status[status],
    passMark: policy.pass_mark,
    hasTp: assignments.some((a) => a.component === "tp"),
    rows,
    date: formatDate(locale, new Date().toISOString()),
  });

  const name = `${t.office.sheet.title.replace(/\s+/g, "-")}-${course.code.replace(/[^A-Za-z0-9_-]/g, "")}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
