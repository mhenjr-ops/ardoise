import { Pin, Trash2 } from "lucide-react";
import { requireInstitution } from "@/lib/session";
import { errorText, getI18n } from "@/lib/i18n/server";
import { fmt } from "@/lib/i18n/messages-engage";
import { formatDateTime } from "@/lib/format";
import { myDepartments, officeFlash, param } from "@/lib/office";
import { Badge, Button, Card, Disclosure, Empty, Field, Flash, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { deleteNotice, postNotice } from "@/app/(app)/admin/office-actions";

type Named = { name: string } | { name: string }[] | null;
type NoticeRow = {
  id: string;
  title: string;
  body: string;
  audience: "everyone" | "students" | "staff";
  level: string | null;
  created_at: string;
  author_id: string | null;
  author: { full_name: string } | { full_name: string }[] | null;
  faculty: Named;
  department: Named;
  programme: Named;
};

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export default async function NoticesPage({ searchParams }: PageProps<"/notices">) {
  const sp = await searchParams;
  const [{ supabase, institution, can, roles, memberships, user }, { t, locale }] = await Promise.all([requireInstitution(), getI18n()]);
  const n = t.office.notices;
  const office = can.manageStudents;
  const canPost = office || roles.includes("dean") || roles.includes("hod");

  const { data } = await supabase
    .from("notices")
    .select(
      "id, title, body, audience, level, created_at, author_id, author:profiles(full_name), faculty:faculties(name), department:departments(name), programme:programmes(name)",
    )
    .eq("institution_id", institution.id)
    .order("created_at", { ascending: false })
    .limit(100);
  const notices = (data ?? []) as unknown as NoticeRow[];

  // Where the poster can send: the office anywhere, a dean their faculty, a head their department.
  let scopes: Array<{ value: string; label: string }> = [];
  if (canPost) {
    const departments = await myDepartments(supabase, institution.id, roles, memberships);
    const [{ data: facData }, { data: progData }] = await Promise.all([
      supabase.from("faculties").select("id, name").eq("institution_id", institution.id).order("name"),
      departments.length
        ? supabase.from("programmes").select("id, name, department_id").in("department_id", departments.map((d) => d.id)).order("name")
        : Promise.resolve({ data: [] }),
    ]);
    const deanOf = new Set(memberships.filter((m) => m.role === "dean" && m.faculty_id).map((m) => m.faculty_id));
    const faculties = ((facData ?? []) as Array<{ id: string; name: string }>).filter((f) => office || deanOf.has(f.id));
    scopes = [
      ...(office ? [{ value: "everyone", label: n.wholeSchool }] : []),
      ...faculties.map((f) => ({ value: `faculty:${f.id}`, label: `${n.faculty} · ${f.name}` })),
      ...departments.map((d) => ({ value: `department:${d.id}`, label: `${n.department} · ${d.name}` })),
      ...((progData ?? []) as Array<{ id: string; name: string }>).map((p) => ({ value: `programme:${p.id}`, label: `${n.programme} · ${p.name}` })),
    ];
  }
  const wanted = param(sp.scope);
  const defaultScope = scopes.find((s) => s.value === wanted)?.value ?? scopes[0]?.value ?? "";
  const scopeLabel = (r: NoticeRow) =>
    one(r.programme)?.name
      ? `${one(r.programme)?.name}${r.level ? ` · ${r.level}` : ""}`
      : (one(r.department)?.name ?? one(r.faculty)?.name ?? n.wholeSchool);

  return (
    <>
      <PageHeader title={n.title} subtitle={n.intro} />
      <div className="max-w-3xl space-y-5">
        <Flash error={errorText(t, param(sp.error))} ok={officeFlash(t, sp, fmt)} />
        {canPost && scopes.length ? (
          <Disclosure summary={n.post} open={!!wanted}>
            <form action={postNotice} className="space-y-4">
              <input type="hidden" name="institution_id" value={institution.id} />
              <input type="hidden" name="back" value="/notices" />
              <Field label={n.heading}>
                <Input name="title" required maxLength={200} />
              </Field>
              <Field label={n.body}>
                <Textarea name="body" required maxLength={5000} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-[1.6fr_1fr_120px]">
                <Field label={n.scope}>
                  <Select name="scope" defaultValue={defaultScope}>
                    {scopes.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={n.audience}>
                  <Select name="audience" defaultValue="everyone">
                    {(["everyone", "students", "staff"] as const).map((a) => (
                      <option key={a} value={a}>
                        {n.audiences[a]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={n.level}>
                  <Input name="level" placeholder="200" maxLength={20} />
                </Field>
              </div>
              <Button type="submit">{n.send}</Button>
            </form>
          </Disclosure>
        ) : null}

        {notices.length === 0 ? (
          <Empty>{n.empty}</Empty>
        ) : (
          <ul className="space-y-3">
            {notices.map((r) => (
              <li key={r.id} id={r.id} className="scroll-mt-24">
                <Card className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-[16px] font-bold text-slate-900">
                      <Pin size={15} className="text-ochre-600" aria-hidden />
                      {r.title}
                    </h2>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge>{scopeLabel(r)}</Badge>
                      {r.audience !== "everyone" ? <Badge tone="info">{n.audiences[r.audience]}</Badge> : null}
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-slate-700">{r.body}</p>
                  <div className="mt-3 flex items-center justify-between gap-3 text-[13px] text-slate-500">
                    <span>{fmt(n.by, { name: one(r.author)?.full_name ?? "", date: formatDateTime(locale, r.created_at) })}</span>
                    {r.author_id === user.id || office ? (
                      <form action={deleteNotice}>
                        <input type="hidden" name="notice_id" value={r.id} />
                        <input type="hidden" name="back" value="/notices" />
                        <button type="submit" className="inline-flex items-center gap-1 text-slate-400 hover:text-terracotta-600">
                          <Trash2 size={13} aria-hidden />
                          {t.common.delete}
                        </button>
                      </form>
                    ) : null}
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
