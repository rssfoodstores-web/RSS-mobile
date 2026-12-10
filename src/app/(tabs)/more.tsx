import { Text, View } from '../../lib/themedNative';
import { router } from 'expo-router';
import { useState } from 'react';

import { backend, message } from '../../lib/backend';
import { CONTACT_PAGE_SETTING_KEY, DEFAULT_CONTACT_PAGE_CONTENT, normalizeContactPageContent } from '../../lib/contactPage';
import { openPublicUrl, usePublicData } from '../../lib/publicPages';
import { useShop } from '../../lib/shop';
import { Button, Field, Page, styles } from '../../lib/ui';

const load = async () => {
  const client = backend();
  const [settings, social] = await Promise.all([
    client.from('app_settings').select('value').eq('key', CONTACT_PAGE_SETTING_KEY).maybeSingle(),
    client.from('social_media_links').select('id,platform,url').eq('is_active', true).order('id'),
  ]);
  return { newsletter: normalizeContactPageContent(settings.data?.value).newsletter, links: social.data ?? [] };
};

export default function More() {
  const { session } = useShop();
  const { data } = usePublicData(load, { newsletter: DEFAULT_CONTACT_PAGE_CONTENT.newsletter, links: [] });
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function subscribe() {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      const address = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error('Enter a valid email address.');
      const { error } = await backend().from('newsletter_subscriptions').insert({ email: address, source: 'mobile' });
      if (error && error.code !== '23505') throw error;
      setStatus('You’re subscribed to the RSS Foods newsletter.');
      setEmail('');
    } catch (error) { setStatus(message(error)); }
    finally { setBusy(false); }
  }

  return <Page>
    <Text style={styles.heading}>More from RSS Foods</Text>
    {session ? <Button title="Order history" secondary action={() => router.push('/orders')} /> : null}
    {([
      ['Promotions', '/promotions'], ['About RSS Foods', '/about'], ['Contact and support', '/contact'],
      ['FAQs', '/faqs'], ['Terms and conditions', '/terms'], ['Privacy policy', '/privacy'],
    ] as const).map(([label, path]) => <Button key={path} title={label} secondary action={() => router.push(path)} />)}
    <View style={styles.card}>
      <Text style={styles.label}>{data.newsletter.title}</Text>
      <Text style={styles.body}>{data.newsletter.description}</Text>
      <Field value={email} onChangeText={setEmail} placeholder={data.newsletter.emailPlaceholder} keyboardType="email-address" autoCapitalize="none" maxLength={254} />
      <Button title={busy ? 'Subscribing…' : data.newsletter.buttonText} disabled={busy || !email.trim()} action={() => void subscribe()} />
      {status ? <Text accessibilityLiveRegion="polite" style={styles.body}>{status}</Text> : null}
    </View>
    {data.links.length ? <Text style={styles.label}>Follow RSS Foods</Text> : null}
    {data.links.map((link) => <Button key={link.id} title={link.platform} secondary action={() => void openPublicUrl(link.url).catch((error) => setStatus(message(error)))} />)}
  </Page>;
}
