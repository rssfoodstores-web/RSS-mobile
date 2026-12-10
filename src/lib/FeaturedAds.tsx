import { Text, View } from './themedNative';
import { useState } from 'react';
import { Image } from 'react-native';
import { backend, message } from './backend';
import { openPublicUrl, publicUrl, site, usePublicData } from './publicPages';
import { Button, styles } from './ui';

async function loadAds() {
  const { data, error } = await backend().from('ads')
    .select('id,title,body,media_url,media_type,click_url,cta_label,campaign_starts_at,campaign_ends_at')
    .eq('placement', 'home_inline').eq('is_active', true).order('sort_order', { ascending: false }).order('created_at', { ascending: false }).limit(12);
  if (error) return [];
  const now = Date.now();
  return (data ?? []).filter((ad) =>
    (!ad.campaign_starts_at || Date.parse(ad.campaign_starts_at) <= now) &&
    (!ad.campaign_ends_at || Date.parse(ad.campaign_ends_at) >= now)).slice(0, 3);
}

export function FeaturedAds() {
  const { data } = usePublicData(loadAds, []);
  const [error, setError] = useState('');
  if (!data.length) return null;
  return <>
    <Text style={styles.heading}>Featured campaigns</Text>
    {data.map((ad) => {
      const media = publicUrl(ad.media_url);
      return <View key={ad.id} style={styles.card}>
        {media && ad.media_type === 'image' ? <Image source={{ uri: media }} style={styles.image} resizeMode="contain" /> : null}
        <Text style={styles.label}>{ad.title}</Text>
        {ad.body ? <Text style={styles.body}>{ad.body}</Text> : null}
        {media && ad.media_type === 'video' ? <Button title="Play video" secondary action={() => void openPublicUrl(media).catch((error) => setError(message(error)))} /> : null}
        {ad.click_url ? <Button title={ad.cta_label || 'Learn more'} secondary
          action={() => void openPublicUrl(site + '/ads/redirect/' + encodeURIComponent(ad.id)).catch((error) => setError(message(error)))} /> : null}
      </View>;
    })}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </>;
}
