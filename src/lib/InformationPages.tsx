import { Pressable, Text, View } from './themedNative';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useState } from 'react';
import { Image } from 'react-native';
import { backend } from './backend';
import {
  DEFAULT_FAQ_PAGE_CONTENT, DEFAULT_PRIVACY_PAGE_CONTENT, DEFAULT_TERMS_PAGE_CONTENT,
  FAQ_PAGE_SETTING_KEY, PRIVACY_PAGE_SETTING_KEY, TERMS_PAGE_SETTING_KEY,
  normalizeDocumentPageContent, normalizeFaqPageContent,
} from './contentPages';
import { Page, styles } from './ui';
import { site, usePublicData } from './publicPages';

async function setting(key: string) {
  const { data } = await backend().from('app_settings').select('value').eq('key', key).maybeSingle();
  return data?.value;
}

const loadFaqs = async () => normalizeFaqPageContent(await setting(FAQ_PAGE_SETTING_KEY) ?? DEFAULT_FAQ_PAGE_CONTENT);

export function FaqPage() {
  const { data } = usePublicData(loadFaqs, DEFAULT_FAQ_PAGE_CONTENT);
  const [open, setOpen] = useState<string | null>(null);
  return <Page>
    <Text style={styles.heading}>{data.pageTitle}</Text>
    <Text style={styles.body}>{data.introDescription}</Text>
    {data.items.map((item) => <View key={item.id} style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open === item.id }}
        onPress={() => setOpen(open === item.id ? null : item.id)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}>
        <Text style={[styles.label, { flex: 1 }]}>{item.question}</Text>
        <Ionicons name={open === item.id ? 'chevron-up' : 'chevron-down'} size={18} />
      </Pressable>
      {open === item.id && <Text style={styles.body}>{item.answer}</Text>}
    </View>)}
  </Page>;
}

export function LegalPage({ privacy = false }: { privacy?: boolean }) {
  const fallback = privacy ? DEFAULT_PRIVACY_PAGE_CONTENT : DEFAULT_TERMS_PAGE_CONTENT;
  const load = useCallback(async () => normalizeDocumentPageContent(
    await setting(privacy ? PRIVACY_PAGE_SETTING_KEY : TERMS_PAGE_SETTING_KEY) ?? fallback, fallback,
  ), [fallback, privacy]);
  const { data } = usePublicData(load, fallback);
  return <Page>
    <Text style={styles.heading}>{data.pageTitle}</Text>
    <Text style={styles.body}>{data.introDescription}</Text>
    {data.sections.map((section) => <View key={section.id} style={styles.card}>
      <Text style={styles.label}>{section.title}</Text>
      {section.paragraphs.map((item, i) => <Text key={i} style={styles.body}>{item}</Text>)}
      {section.bullets.map((item, i) => <Text key={i} style={styles.body}>{'• ' + item}</Text>)}
      {section.note ? <Text style={styles.body}>{section.note}</Text> : null}
    </View>)}
    {data.closingTitle ? <Text style={styles.label}>{data.closingTitle}</Text> : null}
    {data.closingDescription ? <Text style={styles.body}>{data.closingDescription}</Text> : null}
  </Page>;
}

export function AboutPage() {
  return <Page>
    <Text style={styles.heading}>About RSS Foods</Text>
    <Image accessibilityLabel="RSS Foods marketplace" source={{ uri: site + '/images/about/hero-1.png' }} style={styles.image} />
    <Text style={styles.body}>RSS Foods brings fresh ingredients and everyday food essentials from trusted suppliers to households and businesses.</Text>
    <Text style={styles.label}>Our values</Text>
    <Text style={styles.body}>Integrity, quality, customer service, and sustainability guide how we work with customers and local suppliers.</Text>
    <Image accessibilityLabel="The RSS Foods journey" source={{ uri: site + '/images/about/journey.png' }} style={styles.image} />
    <Text style={styles.label}>Our journey</Text>
    <Text style={styles.body}>RSS Foods started with the idea of making quality food easier to access. We bring convenience, trust, and freshness together in one marketplace.</Text>
    <Image accessibilityLabel="The RSS Foods vision" source={{ uri: site + '/images/about/vision.png' }} style={styles.image} />
    <Text style={styles.label}>Our vision</Text>
    <Text style={styles.body}>Make safe, affordable food accessible to individuals, families, and businesses.</Text>
  </Page>;
}
