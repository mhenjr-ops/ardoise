import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import type { createClient } from "@/lib/supabase/server";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/messages-engage";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Heads, deans and the registrar: marks waiting for approval this semester, on the home page. */
export async function MarksWaiting({ supabase, institutionId, t }: { supabase: Supabase; institutionId: string; t: Messages }) {
  const { data: semester } = await supabase.rpc("current_semester", { inst: institutionId });
  if (!semester) return null;
  const { data } = await supabase.rpc("marks_board", { p_institution: institutionId, p_semester: semester, p_department: null });
  const rows = (data ?? []) as Array<{ status: string; late: boolean }>;
  const waiting = rows.filter((r) => r.status === "submitted").length;
  const late = rows.filter((r) => r.late).length;
  if (!rows.length || (waiting === 0 && late === 0)) return null;
  const m = t.office.marks;
  return (
    <Link
      href="/admin/marks"
      className="mb-6 flex items-center gap-3 rounded-[var(--radius-card)] border border-ochre-200 bg-ochre-50 px-5 py-3.5 text-[15px] text-ochre-800 hover:bg-ochre-100"
    >
      <ClipboardCheck size={20} aria-hidden />
      <span className="font-semibold">{m.title}</span>
      <span>{fmt(m.summary, { approved: rows.filter((r) => r.status === "approved").length, total: rows.length, submitted: waiting, late })}</span>
    </Link>
  );
}
