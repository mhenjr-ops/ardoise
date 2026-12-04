import * as DocumentPicker from 'expo-document-picker';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/text';
import { Badge, Button, Card, Row, Screen, colors, fonts } from '@/components/ui';
import { sendFormB, type FormBApplied, type FormBPreview, type PickedPdf } from '@/lib/form-b';
import { fmt, useI18n } from '@/lib/i18n';

type State =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'error'; code: string }
  | { kind: 'preview'; pdf: PickedPdf; data: FormBPreview }
  | { kind: 'applying'; pdf: PickedPdf; data: FormBPreview }
  | { kind: 'done'; data: FormBApplied };

/** The student picks their Form B (PDF), sees the courses it lists, then joins them. */
export default function RegistrationScreen() {
  const { t } = useI18n();
  const f = t.formB;
  const [state, setState] = useState<State>({ kind: 'idle' });
  const err = (code: string) => (f.errors as Record<string, string>)[code] ?? f.errors.generic;

  async function choose() {
    const picked = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
    if (picked.canceled || !picked.assets[0]) return;
    const a = picked.assets[0];
    const pdf: PickedPdf = { uri: a.uri, name: a.name, file: (a as { file?: File }).file };
    setState({ kind: 'reading' });
    const json = await sendFormB(pdf, 'check');
    if (json.error || !json.result) return setState({ kind: 'error', code: json.error ?? 'generic' });
    const data = json.result as FormBPreview;
    if (!data.matricule_ok) return setState({ kind: 'error', code: 'form_b_not_yours' });
    if (data.year_ok === false) return setState({ kind: 'error', code: 'form_b_wrong_year' });
    if (data.used_by_other) return setState({ kind: 'error', code: 'form_b_used' });
    if (!data.courses.length) return setState({ kind: 'error', code: 'form_b_no_courses' });
    setState({ kind: 'preview', pdf, data });
  }

  async function apply(pdf: PickedPdf, data: FormBPreview) {
    setState({ kind: 'applying', pdf, data });
    const json = await sendFormB(pdf, 'apply');
    if (json.error || !json.result) return setState({ kind: 'error', code: json.error ?? 'generic' });
    setState({ kind: 'done', data: json.result as FormBApplied });
  }

  // The credits read against the total printed on the form: a gap means a line was missed.
  function creditsLine(d: FormBPreview) {
    if (d.credits_form === null || d.credits_form === undefined) return null;
    const read = d.courses.reduce((sum, c) => sum + Number(c.credits ?? 0), 0);
    const ok = Math.abs(read - Number(d.credits_form)) < 0.01;
    return (
      <Text style={[st.body, !ok && { color: colors.danger }]}>
        {ok ? `✓ ${fmt(f.creditsMatch, { n: read })}` : fmt(f.creditsMismatch, { read, total: Number(d.credits_form) })}
      </Text>
    );
  }

  const busy = state.kind === 'reading' || state.kind === 'applying';
  return (
    <>
      <Stack.Screen options={{ title: f.title }} />
      <Screen>
        <Card style={{ padding: 16, gap: 12 }}>
          <Text style={st.body}>{f.intro}</Text>
          <Button title={state.kind === 'reading' ? f.reading : f.choose} onPress={choose} loading={state.kind === 'reading'} disabled={busy} />
          <Text style={st.muted}>{f.photoNote}</Text>
        </Card>

        {state.kind === 'error' ? (
          <Card style={[st.notice, { backgroundColor: colors.dangerSoft }]}>
            <Text style={[st.body, { color: colors.danger }]}>{err(state.code)}</Text>
          </Card>
        ) : null}

        {state.kind === 'done' ? (
          <Card style={[st.notice, { backgroundColor: colors.leafSoft }]}>
            <Text style={[st.body, { color: colors.leaf }]}>
              {fmt(f.done, { joined: state.data.joined, waiting: state.data.waiting, removed: state.data.removed })}
            </Text>
          </Card>
        ) : null}

        {state.kind === 'preview' || state.kind === 'applying' ? (
          <>
            <Card style={{ padding: 16, gap: 6 }}>
              <Text style={st.body}>✓ {fmt(f.matriculeOk, { m: state.data.matricule })}</Text>
              <Text style={st.body}>
                {state.data.year_ok ? `✓ ${fmt(f.yearOk, { y: state.data.academic_year ?? '' })}` : f.yearUnknown}
              </Text>
              <Text style={st.body}>✓ {fmt(f.formFor, { s: state.data.semester })}</Text>
              {state.data.major ? (
                <Text style={st.muted}>
                  {state.data.department ? fmt(f.programme, { major: state.data.major, department: state.data.department }) : state.data.major}
                </Text>
              ) : null}
              {creditsLine(state.data)}
              <Text style={st.strong}>{fmt(f.found, { n: state.data.courses.length })}</Text>
              <Button
                title={state.kind === 'applying' ? f.registering : fmt(f.register, { n: state.data.courses.length })}
                onPress={() => apply(state.pdf, state.data)}
                loading={state.kind === 'applying'}
                variant="accent"
              />
            </Card>
            <Card>
              {state.data.courses.map((c) => (
                <Row key={`${c.code}-${c.semester}`} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={st.code}>{c.code}</Text>
                    <Badge
                      label={c.status === 'in' ? f.statusIn : c.status === 'joins' ? f.statusJoins : f.statusWaiting}
                      tone={c.status === 'in' ? 'success' : c.status === 'joins' ? 'neutral' : 'warn'}
                    />
                  </View>
                  <Text style={st.body}>
                    {c.title}
                    {c.learned ? <Text style={st.newTag}>{`  ${f.newTag}`}</Text> : null}
                  </Text>
                  {c.credits ? <Text style={st.muted}>{fmt(f.credits, { n: Number(c.credits) })}</Text> : null}
                </Row>
              ))}
            </Card>
            {state.data.other_semester?.length ? (
              <Text style={st.muted}>
                {fmt(f.otherSemester, { n: state.data.other_semester.length, codes: state.data.other_semester.join(', ') })}
              </Text>
            ) : null}
            {state.data.unknown.length ? <Text style={st.muted}>{fmt(f.unknown, { codes: state.data.unknown.join(', ') })}</Text> : null}
            {state.data.courses.some((c) => c.learned) ? <Text style={st.muted}>{f.newNote}</Text> : null}
            <Text style={st.muted}>{f.dropNote}</Text>
          </>
        ) : null}
      </Screen>
    </>
  );
}

const st = StyleSheet.create({
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.text },
  strong: { fontFamily: fonts.bold, fontSize: 16, color: colors.text, marginTop: 6 },
  muted: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, color: colors.muted },
  code: { fontFamily: fonts.bold, fontSize: 15, color: colors.board },
  notice: { padding: 14 },
  newTag: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ochreText },
});
