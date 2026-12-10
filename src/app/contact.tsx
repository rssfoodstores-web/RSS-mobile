import { Text, View } from '../lib/themedNative';
import { useState } from 'react';

import { backend, message } from '../lib/backend';
import { Button, Field, Page, styles } from '../lib/ui';
import { buildContactMethodHref, CONTACT_PAGE_SETTING_KEY, DEFAULT_CONTACT_PAGE_CONTENT, normalizeContactPageContent } from '../lib/contactPage';
import { openPublicUrl, usePublicData } from '../lib/publicPages';
import { normalizeSupportConversationSnapshot, type StoredSupportConversationRef, type SupportConversationSnapshot } from '../lib/supportChat';

const load = async () => {
  const { data } = await backend().from('app_settings').select('value').eq('key', CONTACT_PAGE_SETTING_KEY).maybeSingle();
  return normalizeContactPageContent(data?.value);
};
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export default function Contact() {
  const { data } = usePublicData(load, DEFAULT_CONTACT_PAGE_CONTENT);
  const [mode, setMode] = useState<'form' | 'chat'>('form');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [draft, setDraft] = useState('');
  const [conversation, setConversation] = useState<StoredSupportConversationRef | null>(null);
  const [snapshot, setSnapshot] = useState<SupportConversationSnapshot | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function fetchReplies(ref: StoredSupportConversationRef) {
    const { data, error } = await backend().rpc('get_support_conversation_snapshot', {
      p_conversation_id: ref.conversationId, p_access_token: ref.accessToken,
    });
    if (error) throw error;
    const result = normalizeSupportConversationSnapshot(data);
    if (!result) throw new Error('Support replies are unavailable. Try refreshing.');
    setSnapshot(result);
  }

  async function submit(refresh = false) {
    if (busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (refresh && conversation) { await fetchReplies(conversation); return; }
      const text = draft.trim();
      if (!text) throw new Error('Enter a message.');
      const client = backend();
      if (mode === 'chat' && conversation) {
        const { error } = await client.rpc('append_support_customer_message', {
          p_conversation_id: conversation.conversationId, p_access_token: conversation.accessToken ?? '', p_message: text,
        });
        if (error) throw error;
        setDraft('');
        await fetchReplies(conversation);
        return;
      }
      if (!first.trim() || !last.trim() || !validEmail(email.trim())) throw new Error('Enter your name and a valid email address.');
      const { data, error } = await client.rpc('start_support_conversation', {
        p_channel: 'contact_page', p_email: email.trim(), p_initial_message: text, p_name: first.trim() + ' ' + last.trim(),
        p_subject: mode === 'form' ? 'Contact form submission' : null, p_phone: null,
      });
      if (error) throw error;
      setDraft('');
      if (mode === 'form') { setNotice('Your message was sent to RSS Support.'); return; }
      if (!data?.conversationId) throw new Error('Support chat could not be opened.');
      const ref = { conversationId: data.conversationId as string, accessToken: data.accessToken ?? null };
      setConversation(ref);
      await fetchReplies(ref);
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  return <Page>
    <Text style={styles.heading}>{data.introTitle}</Text>
    <Text style={styles.body}>{data.introDescription}</Text>
    {data.methods.map((method) => {
      const href = buildContactMethodHref(method);
      return <View style={styles.card} key={method.id}>
        <Text style={styles.label}>{method.title}</Text>
        <Text style={styles.body}>{method.value}</Text>
        {method.description ? <Text style={styles.body}>{method.description}</Text> : null}
        {href && <Button title={'Open ' + method.title} secondary action={() => void openPublicUrl(href).catch((error) => setError(message(error)))} />}
      </View>;
    })}
    <Button title={mode === 'form' ? 'Open support chat' : 'Open contact form'} secondary disabled={busy}
      action={() => { setMode(mode === 'form' ? 'chat' : 'form'); setDraft(''); setError(''); setNotice(''); }} />
    <View style={styles.card}>
      <Text style={styles.label}>{mode === 'form' ? 'Send a message' : 'Chat with RSS Support'}</Text>
      {mode === 'form' || !conversation ? <>
        <Field value={first} onChangeText={setFirst} placeholder={data.form.firstNamePlaceholder} maxLength={80} />
        <Field value={last} onChangeText={setLast} placeholder={data.form.lastNamePlaceholder} maxLength={80} />
        <Field value={email} onChangeText={setEmail} placeholder={data.form.emailPlaceholder} keyboardType="email-address" autoCapitalize="none" maxLength={254} />
      </> : <>
        {snapshot?.messages.map((entry) => <View key={entry.id}>
          <Text style={styles.label}>{entry.senderRole === 'customer' ? 'You' : 'RSS Support'}</Text>
          <Text style={styles.body}>{entry.body}</Text>
        </View>)}
        <Button title="Refresh replies" secondary disabled={busy} action={() => void submit(true)} />
      </>}
      <Field value={draft} onChangeText={setDraft} placeholder={data.form.messagePlaceholder} multiline maxLength={4000} editable={!busy} />
      <Button title={busy ? 'Please wait…' : mode === 'form' ? data.form.buttonText : 'Send message'} disabled={busy || !draft.trim()} action={() => void submit()} />
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </View>
  </Page>;
}
