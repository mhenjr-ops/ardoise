import { Platform } from 'react-native';
import { WEB_URL } from '@/lib/bot-check';
import { supabase } from '@/lib/supabase';

export type FormBCourse = { code: string; title: string; credits: number | null; semester: string; status: 'in' | 'joins' | 'waiting'; learned?: boolean };
export type FormBPreview = {
  matricule: string;
  matricule_ok: boolean;
  academic_year: string | null;
  year_ok: boolean | null;
  semester: string;
  major?: string | null;
  department?: string | null;
  credits_form?: number | null;
  other_semester: string[];
  courses: FormBCourse[];
  unknown: string[];
  used_by_other: boolean;
};
export type FormBApplied = { registered: number; joined: number; waiting: number; removed: number };
export type PickedPdf = { uri: string; name: string; file?: File };

/**
 * Sends the student's Form B PDF to the website, which reads it: "check" says what it would
 * register, "apply" registers it. The website does the reading so the phone and web agree.
 */
export async function sendFormB(pdf: PickedPdf, mode: 'check' | 'apply'): Promise<{ error?: string; result?: unknown }> {
  if (!WEB_URL.startsWith('http')) return { error: 'generic' };
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { error: 'generic' };
  const body = new FormData();
  if (Platform.OS === 'web' && pdf.file) body.append('file', pdf.file);
  else body.append('file', { uri: pdf.uri, name: pdf.name || 'form-b.pdf', type: 'application/pdf' } as unknown as Blob);
  body.append('mode', mode);
  try {
    const res = await fetch(`${WEB_URL.replace(/\/$/, '')}/api/form-b`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body,
    });
    return (await res.json().catch(() => ({ error: 'generic' }))) as { error?: string; result?: unknown };
  } catch {
    return { error: 'offline' };
  }
}
