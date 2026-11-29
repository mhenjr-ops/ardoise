import { ArrowUpRight } from "lucide-react";
import { requireInstitution } from "@/lib/session";
import { errorText, getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/messages-engage";
import { officeFlash, param } from "@/lib/office";
import { Badge, Button, Card, CardHeader, Empty, Field, Flash, Input, Select, type BadgeTone } from "@/components/ui";
import { promoteStudents } from "../office-actions";

type Outcome = "promote" | "graduate" | "repeat" | "no_results" | "skip";
type PreviewRow = {
  enrollment_id: string;
  student_id: string;
  full_name: string;
  status: string;
  semesters: number;
  admitted: number;
  outcome: Outcome;
  next_level: string;
};
const outcomeTone: Record<Outcome, BadgeTone> = { promote: "success", graduate: "brand", repeat: "danger", no_results: "neutral", skip: "neutral" };

export default async function PromotionPage({ searchParams }: PageProps<"/admin/promotion">) {
  const sp = await searchParams;
  const [{ supabase, institution, can }, { t }] = await Promise.all([requireInstitution(), getI18n()]);
  const p = t.office.promotion;
  if (!can.manageStudents) return <Empty>{t.admin.forbidden}</Empty>;

  const [{ data: progData }, { data: yearData }] = await Promise.all([
    supabase.from("programmes").select("id, name, code").eq("institution_id", institution.id).order("name"),
    supabase.from("academic_years").select("id, label, is_current, starts_on").eq("institution_id", institution.id).order("starts_on", { ascending: false }),
  ]);
  const programmes = (progData ?? []) as Array<{ id: string; name: string; code: string | null }>;
  const years = (yearData ?? []) as Array<{ id: string; label: string; is_current: boolean; starts_on: string | null }>;
  const current = years.find((y) => y.is_current) ?? years[years.length - 1];
  const programme = programmes.find((x) => x.id === param(sp.programme)) ?? null;
  const level = param(sp.level)?.trim() ?? "";
  const from = years.find((y) => y.id === param(sp.from)) ?? current ?? null;
  // The year after the one being closed, when it exists.
  const later = from ? years.filter((y) => (y.starts_on ?? "") > (from.starts_on ?? "")).sort((a, b) => (a.starts_on ?? "").localeCompare(b.starts_on ?? "")) : [];
  const to = years.find((y) => y.id === param(sp.to)) ?? later[0] ?? null;
  const final = param(sp.final) === "on";

  const { data: levelData } =
    programme && from
      ? await supabase.from("programme_enrollments").select("level").eq("programme_id", programme.id).eq("academic_year_id", from.id).limit(1000)
      : { data: [] };
  const levels = [...new Set(((levelData ?? []) as Array<{ level: string }>).map((l) => l.level))].sort();

  const preview: PreviewRow[] =
    programme && level && from
      ? (((await supabase.rpc("promotion_preview", { p_programme: programme.id, p_level: level, p_from_year: from.id, p_final: final })).data ?? []) as PreviewRow[])
      : [];
  const count = (o: Outcome) => preview.filter((r) => r.outcome === o).length;
  const back = `/admin/promotion?${new URLSearchParams({
    ...(programme ? { programme: programme.id } : {}),
    level,
    ...(from ? { from: from.id } : {}),
    ...(to ? { to: to.id } : {}),
    ...(final ? { final: "on" } : {}),
  })}`;

  return (
    <div className="space-y-5">
      <Flash error={errorText(t, param(sp.error))} ok={officeFlash(t, sp, fmt)} />
      <p className="max-w-3xl text-[15px] text-slate-600">{p.intro}</p>
      <Card>
        <CardHeader title={p.title} icon={<ArrowUpRight size={16} aria-hidden />} />
        <form action="/admin/promotion" className="grid items-end gap-3 px-5 py-4 sm:grid-cols-2 lg:grid-cols-[1.6fr_110px_1fr_1fr_auto]">
          <Field label={t.office.programme}>
            <Select name="programme" defaultValue={programme?.id ?? ""} required>
              <option value="" disabled>
                —
              </option>
              {programmes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.office.level}>
            <Input name="level" defaultValue={level} required list="promotion-levels" placeholder="200" />
            <datalist id="promotion-levels">
              {(levels.length ? levels : ["200", "300", "400", "500", "L1", "L2", "L3", "M1"]).map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </Field>
          <Field label={p.from}>
            <Select name="from" defaultValue={from?.id ?? ""}>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={p.to}>
            <Select name="to" defaultValue={to?.id ?? ""}>
              {years.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" variant="secondary">
            {p.preview}
          </Button>
          <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-5">
            <input type="checkbox" name="final" defaultChecked={final} className="h-4 w-4 accent-brand-600" />
            {p.final}
          </label>
        </form>
      </Card>

      {programme && level && from ? (
        preview.length === 0 ? (
          <Empty>{p.empty}</Empty>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(["promote", "graduate", "repeat", "no_results", "skip"] as Outcome[])
                  .filter((o) => count(o) > 0)
                  .map((o) => (
                    <Badge key={o} tone={outcomeTone[o]}>
                      {p.outcomes[o]} : {count(o)}
                    </Badge>
                  ))}
              </div>
              {!to ? (
                <p className="text-sm text-terracotta-600">{p.needYear}</p>
              ) : to.id === from.id ? (
                <p className="text-sm text-terracotta-600">{p.sameYear}</p>
              ) : (
                <form action={promoteStudents}>
                  <input type="hidden" name="programme" value={programme.id} />
                  <input type="hidden" name="level" value={level} />
                  <input type="hidden" name="from" value={from.id} />
                  <input type="hidden" name="to" value={to.id} />
                  {final ? <input type="hidden" name="final" value="on" /> : null}
                  <input type="hidden" name="back" value={back} />
                  <Button type="submit">
                    {p.apply} · {to.label}
                  </Button>
                </form>
              )}
            </div>
            <Card className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">{t.lmd.student}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{p.semesters}</th>
                    <th className="px-3 py-2.5 font-semibold">{t.office.status}</th>
                    <th className="px-3 py-2.5 font-semibold">{p.nextLevel}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((r) => (
                    <tr key={r.enrollment_id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{r.full_name}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums">
                        {r.admitted}/{r.semesters}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={outcomeTone[r.outcome]}>{p.outcomes[r.outcome]}</Badge>
                      </td>
                      <td className="px-3 py-2.5">{r.outcome === "graduate" ? "—" : r.next_level}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )
      ) : null}
    </div>
  );
}
