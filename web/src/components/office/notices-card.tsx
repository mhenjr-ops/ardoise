import Link from "next/link";
import { Pin } from "lucide-react";
import type { createClient } from "@/lib/supabase/server";
import type { Locale, Messages } from "@/lib/i18n/messages";
import { formatDate } from "@/lib/format";
import { Card, CardHeader } from "@/components/ui";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The latest notices that reach the reader, on the home page. Nothing when there are none. */
export async function NoticesCard({ supabase, institutionId, t, locale }: { supabase: Supabase; institutionId: string; t: Messages; locale: Locale }) {
  const { data } = await supabase
    .from("notices")
    .select("id, title, body, created_at")
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false })
    .limit(3);
  const notices = (data ?? []) as Array<{ id: string; title: string; body: string; created_at: string }>;
  if (notices.length === 0) return null;
  return (
    <Card>
      <CardHeader
        title={t.office.notices.latest}
        icon={<Pin size={16} aria-hidden />}
        action={
          <Link href="/notices" className="text-[13.5px] font-semibold text-brand-600 hover:underline">
            {t.shell.viewAll}
          </Link>
        }
      />
      <ul className="divide-y divide-slate-100">
        {notices.map((n) => (
          <li key={n.id}>
            <Link href={`/notices#${n.id}`} className="block px-5 py-3 hover:bg-slate-50">
              <span className="block text-[15px] font-semibold text-slate-900">{n.title}</span>
              <span className="line-clamp-2 text-[13.5px] text-slate-600">{n.body}</span>
              <span className="text-[12.5px] text-slate-400">{formatDate(locale, n.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
