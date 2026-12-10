import { Pressable, Text, View } from './themedNative';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Image, Platform, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { backend } from './backend';
import { openPublicUrl, publicUrl, site } from './publicPages';
import { Button, styles } from './ui';
import { promotionMediaDocument, promotionMediaHref, type PromotionCampaign, type PromotionMedia, type PromotionPlacement } from './promotionMedia';

export async function loadPromotions(): Promise<PromotionCampaign[]> {
  const { data, error } = await backend().rpc('live_promotion_campaigns');
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export function useLivePromotionCampaigns() {
  const [campaigns, setCampaigns] = useState<PromotionCampaign[]>([]);
  useFocusEffect(useCallback(() => {
    let active = true;
    let revision = 0;
    async function refresh() {
      if (AppState.currentState !== 'active') return;
      const request = ++revision;
      try {
        const result = await loadPromotions();
        if (active && request === revision) setCampaigns(result);
      } catch {}
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 20_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, []));
  return campaigns;
}

function sandboxedHtml(html: string) {
  const escaped = promotionMediaDocument(html).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html,body{margin:0;height:100%;overflow:hidden}iframe{width:100%;height:100%;border:0}</style>
    </head><body><iframe sandbox="" referrerpolicy="no-referrer" srcdoc="${escaped}"></iframe></body></html>`;
}

export function PromotionArtwork({ media, campaignId, compact, linked, onError }: {
  media?: PromotionMedia; campaignId: string; compact?: boolean; linked?: boolean; onError: (error: unknown) => void;
}) {
  if (media?.type === 'html') {
    if (Platform.OS === 'web') return <Button title="View campaign media" secondary
      action={() => void openPublicUrl(site + '/promotions/' + encodeURIComponent(campaignId)).catch(onError)} />;
    return <View pointerEvents="none" accessible accessibilityLabel={media.alt || media.name}
      style={[promotion.artwork, { height: compact ? 184 : 245 }]}>
      <WebView source={{ html: sandboxedHtml(media.html) }} style={{ flex: 1, backgroundColor: 'transparent' }}
        originWhitelist={['*']} javaScriptEnabled={false} domStorageEnabled={false} scrollEnabled={false} bounces={false}
        allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
        setSupportMultipleWindows={false} mixedContentMode="never"
        onShouldStartLoadWithRequest={(request) => request.url === 'about:blank' || request.url === 'about:srcdoc'} />
    </View>;
  }
  const url = media && publicUrl(media.url);
  if (!media || !url?.startsWith('https://')) return null;
  if (media.type === 'image') {
    return <Image accessibilityLabel={media.alt || media.name} source={{ uri: url }} style={styles.image} resizeMode="contain" />;
  }
  if (Platform.OS === 'web') {
    return linked ? <Text style={styles.label}>{media.alt || media.name}</Text>
      : <Button title="Play campaign video" secondary action={() => void openPublicUrl(url).catch(onError)} />;
  }
  const videoUrl = new URL(url).href.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src https:; style-src 'unsafe-inline'">
    <style>body{margin:0;background:#151219}video{display:block;width:100%;height:100vh;object-fit:contain}</style>
    <video src="${videoUrl}" playsinline ${linked ? 'muted autoplay loop' : 'controls'}></video>`;
  return <View pointerEvents={linked ? 'none' : 'auto'} style={[promotion.artwork, { height: compact ? 184 : 245 }]}>
    <WebView accessibilityLabel={media.alt || media.name} source={{ html }} style={{ flex: 1 }}
      originWhitelist={['*']} javaScriptEnabled={false} domStorageEnabled={false} scrollEnabled={false}
      allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={!linked}
      allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      setSupportMultipleWindows={false} mixedContentMode="never"
      onShouldStartLoadWithRequest={(request) => request.url === 'about:blank'} />
  </View>;
}

export function PlacedPromotions({ campaigns, placement, onError, fallback = null }: {
  campaigns: PromotionCampaign[]; placement: PromotionPlacement;
  onError: (error: unknown) => void; fallback?: React.ReactNode;
}) {
  const entries = campaigns.flatMap((campaign) => (campaign.media ?? []).filter((media) => media.placements?.includes(placement))
    .map((media) => ({ campaign, media })));
  if (!entries.length) return fallback;
  return <View style={promotion.placement}>{entries.map(({ campaign, media }) => {
    const campaignPath = '/promotions/' + encodeURIComponent(campaign.id);
    const destination = promotionMediaHref(media, campaignPath);
    const artwork = <PromotionArtwork media={media} campaignId={campaign.id} compact={placement === 'site_banner'}
      linked={Boolean(destination)} onError={onError} />;
    return destination ? <Pressable key={campaign.id + '-' + media.id} accessibilityRole="button"
      accessibilityLabel={media.alt || media.name || campaign.name} style={promotion.artwork} onPress={() => {
        if (destination === campaignPath) router.push({ pathname: '/promotions/[id]', params: { id: campaign.id } });
        else void openPublicUrl(destination).catch(onError);
      }}>
      {artwork}
    </Pressable> : <View key={campaign.id + '-' + media.id} style={promotion.artwork}>{artwork}</View>;
  })}</View>;
}

export function PromotionCard({ item, onError }: { item: PromotionCampaign; onError: (error: unknown) => void }) {
  return <View style={styles.card}>
    <PromotionArtwork media={item.media?.[0]} campaignId={item.id} onError={onError} />
    <Text style={styles.label}>{item.name}</Text>
    {item.description ? <Text style={styles.body}>{item.description}</Text> : null}
    <Button title="View promotion" action={() => router.push({ pathname: '/promotions/[id]', params: { id: item.id } })} />
  </View>;
}

const promotion = StyleSheet.create({
  placement: { gap: 10 },
  artwork: { overflow: 'hidden', borderRadius: 14 },
});
