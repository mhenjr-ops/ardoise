"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { actionSession } from "@/lib/session";
import { errorCode } from "@/lib/errors";
import { cameroonLocalToIso } from "@/lib/format";
import { backPath, dateValue, withFlash } from "@/lib/office";

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

/** Runs one database function and comes back to the page with a confirmation or the error. */
async function run(formData: FormData, fallback: string, fn: string, args: Record<string, unknown>, ok = "saved") {
  const back = backPath(formData, fallback);
  const { supabase } = await actionSession();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) redirect(withFlash(back, "error", errorCode(error)));
  revalidatePath(back.split("?")[0]);
  return { back, data, ok };
}

// ---- Marks --------------------------------------------------------------------------------

export async function submitMarks(formData: FormData) {
  const course = str(formData, "course_id");
  const { back } = await run(formData, `/courses/${course}/grades`, "submit_course_marks", { p_course: course, p_note: str(formData, "note") });
  redirect(withFlash(back, "ok", "marks_submitted"));
}

export async function approveMarks(formData: FormData) {
  const { back } = await run(formData, "/admin/marks", "review_course_marks", { p_course: str(formData, "course_id"), p_approve: true, p_note: null });
  redirect(withFlash(back, "ok", "saved"));
}

export async function returnMarks(formData: FormData) {
  const { back } = await run(formData, "/admin/marks", "review_course_marks", {
    p_course: str(formData, "course_id"),
    p_approve: false,
    p_note: str(formData, "note"),
  });
  redirect(withFlash(back, "ok", "saved"));
}

export async function reopenMarks(formData: FormData) {
  const { back } = await run(formData, "/admin/marks", "reopen_course_marks", { p_course: str(formData, "course_id"), p_note: str(formData, "note") });
  redirect(withFlash(back, "ok", "saved"));
}

export async function remindMarks(formData: FormData) {
  const { back, data } = await run(formData, "/admin/marks", "remind_course_marks", { p_course: str(formData, "course_id") });
  redirect(withFlash(back, "ok", "reminded", { n: Number(data ?? 0) }));
}

export async function saveSemesterDates(formData: FormData) {
  const { back } = await run(formData, "/admin/marks", "set_semester_dates", {
    p_semester: str(formData, "semester_id"),
    p_marks_deadline: dateValue(formData, "marks_deadline"),
    p_registration_opens: dateValue(formData, "registration_opens"),
    p_registration_closes: dateValue(formData, "registration_closes"),
  });
  redirect(withFlash(back, "ok", "saved"));
}

// ---- Registration -------------------------------------------------------------------------

export async function setStudentStatus(formData: FormData) {
  const { back } = await run(formData, "/admin/registration", "set_student_status", {
    p_enrollment: str(formData, "enrollment_id"),
    p_status: str(formData, "status"),
    p_note: str(formData, "note"),
  });
  redirect(withFlash(back, "ok", "saved"));
}

// ---- Moving up a year ---------------------------------------------------------------------

export async function promoteStudents(formData: FormData) {
  const from = str(formData, "from");
  const to = str(formData, "to");
  const fallback = "/admin/promotion";
  if (!from || !to || from === to) redirect(withFlash(backPath(formData, fallback), "error", "invalid"));
  const { back, data } = await run(formData, fallback, "promote_students", {
    p_programme: str(formData, "programme"),
    p_level: str(formData, "level"),
    p_from_year: from,
    p_to_year: to,
    p_final: formData.get("final") === "on",
  });
  const r = (data ?? {}) as Record<string, number>;
  redirect(
    withFlash(back, "ok", "promoted", {
      promoted: r.promoted ?? 0,
      repeating: r.repeating ?? 0,
      graduated: r.graduated ?? 0,
      skipped: r.skipped ?? 0,
    }),
  );
}

// ---- Department ---------------------------------------------------------------------------

export async function assignTeacher(formData: FormData) {
  const user = str(formData, "user_id");
  const back = backPath(formData, "/admin/department");
  if (!user) redirect(withFlash(back, "error", "invalid"));
  await run(formData, "/admin/department", "assign_course_teacher", { p_course: str(formData, "course_id"), p_user: user, p_assign: true });
  redirect(withFlash(back, "ok", "saved"));
}

export async function unassignTeacher(formData: FormData) {
  const { back } = await run(formData, "/admin/department", "assign_course_teacher", {
    p_course: str(formData, "course_id"),
    p_user: str(formData, "user_id"),
    p_assign: false,
  });
  redirect(withFlash(back, "ok", "saved"));
}

export async function openDepartmentCourse(formData: FormData) {
  const { back } = await run(formData, "/admin/department", "open_department_course", { p_catalogue: str(formData, "catalogue_id") });
  redirect(withFlash(back, "ok", "opened"));
}

// ---- Notices ------------------------------------------------------------------------------

export async function postNotice(formData: FormData) {
  // One "scope" field: everyone, or faculty:<id>, department:<id>, programme:<id>.
  const [kind, id] = str(formData, "scope").split(":");
  const scoped = (k: string) => (kind === k && id ? id : null);
  const { back, data } = await run(formData, "/notices", "post_notice", {
    p_institution: str(formData, "institution_id"),
    p_title: str(formData, "title"),
    p_body: str(formData, "body"),
    p_audience: str(formData, "audience") || "everyone",
    p_faculty: scoped("faculty"),
    p_department: scoped("department"),
    p_programme: scoped("programme"),
    p_level: kind === "programme" ? str(formData, "level") || null : null,
  });
  revalidatePath("/dashboard");
  const r = (data ?? {}) as { recipients?: number };
  redirect(withFlash(back, "ok", "sent", { n: r.recipients ?? 0 }));
}

export async function deleteNotice(formData: FormData) {
  const { back } = await run(formData, "/notices", "delete_notice", { p_notice: str(formData, "notice_id") });
  revalidatePath("/dashboard");
  redirect(withFlash(back, "ok", "saved"));
}

// ---- Exams --------------------------------------------------------------------------------

export async function saveExam(formData: FormData) {
  const day = str(formData, "day");
  const starts = cameroonLocalToIso(day && str(formData, "starts") ? `${day}T${str(formData, "starts")}` : null);
  const ends = cameroonLocalToIso(day && str(formData, "ends") ? `${day}T${str(formData, "ends")}` : null);
  const back = backPath(formData, "/admin/exams");
  if (!starts || !ends) redirect(withFlash(back, "error", "invalid"));
  await run(formData, "/admin/exams", "save_exam_slot", {
    p_course: str(formData, "course_id"),
    p_session: str(formData, "session") === "2" ? 2 : 1,
    p_starts: starts,
    p_ends: ends,
    p_room: str(formData, "room"),
    p_notes: str(formData, "notes"),
    p_invigilators: formData.getAll("invigilators").map(String).filter(Boolean),
  });
  revalidatePath("/calendar");
  redirect(withFlash(back, "ok", "exam"));
}

export async function deleteExam(formData: FormData) {
  const { back } = await run(formData, "/admin/exams", "delete_exam_slot", { p_slot: str(formData, "slot_id") });
  revalidatePath("/calendar");
  redirect(withFlash(back, "ok", "saved"));
}
