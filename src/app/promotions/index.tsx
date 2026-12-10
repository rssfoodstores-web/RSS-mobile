import { Text } from '../../lib/themedNative';
import { useState } from 'react';

import { message } from '../../lib/backend';
import { PromotionCard, loadPromotions } from '../../lib/PromotionCard';
import { usePublicData } from '../../lib/publicPages';
import { Button, Page, styles } from '../../lib/ui';
import { LoadingAnimation } from '../../lib/LoadingAnimation';

export default function Promotions() {
  const { data, loading, error, retry } = usePublicData(loadPromotions, []);
  const [mediaError, setMediaError] = useState('');
  return <Page>
    <Text style={styles.heading}>Promotions</Text>
    {loading ? <LoadingAnimation label="Loading promotions" /> : null}
    {error || mediaError ? <Text accessibilityRole="alert" style={styles.error}>{error || mediaError}</Text> : null}
    {error ? <Button title="Try again" action={retry} /> : null}
    {!loading && !error && !data.length ? <Text style={styles.body}>Check back soon for new promotions.</Text> : null}
    {data.map((item) => <PromotionCard key={item.id} item={item} onError={(error) => setMediaError(message(error))} />)}
  </Page>;
}
