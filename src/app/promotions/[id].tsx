import { Text, View } from '../../lib/themedNative';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Share } from 'react-native';
import { backend, message } from '../../lib/backend';
import { useShop } from '../../lib/shop';
import { loadPromotions, PromotionArtwork } from '../../lib/PromotionCard';
import { moduleRuleDescriptions, type ModulePackage, type ModuleState } from '../../lib/promotionModule';
import { usePublicData } from '../../lib/publicPages';
import { Button, Page, styles } from '../../lib/ui';
import { LoadingAnimation } from '../../lib/LoadingAnimation';

type Ticket = { signedIn: boolean; active: boolean; name?: string; email?: string; ticket: null | { id: string; issuedAt: string; usedAt: string | null } };
type PromotionModule = { name: string; package: Omit<ModulePackage, 'admin'> };
const empty = { campaign: undefined as Awaited<ReturnType<typeof loadPromotions>>[number] | undefined, module: null as PromotionModule | null, state: null as ModuleState | null, ticket: null as Ticket | null };

export default function PromotionDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useShop();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const userId = session?.user.id;
  const load = useCallback(async () => {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id ?? '')) return empty;
    const client = backend();
    const [campaigns, definition] = await Promise.all([loadPromotions(), client.rpc('public_promotion_module', { p_campaign: id })]);
    if (definition.error) throw definition.error;
    const campaign = campaigns.find((item) => item.id === id);
    const module = definition.data as PromotionModule | null;
    if (!module || !userId) return { ...empty, campaign, module };
    const ticketMode = module.package.settings.eventTickets === true;
    const { data, error } = await client.rpc(ticketMode ? 'promotion_event_ticket_state' : 'promotion_module_state',
      ticketMode ? { p_campaign: id, p_issue: false } : { p_campaign: id });
    if (error) throw error;
    return { campaign, module, state: ticketMode ? null : data as ModuleState, ticket: ticketMode ? data as Ticket : null };
  }, [id, userId]);
  const { data, loading, error: loadError, retry } = usePublicData(load, empty);
  const ticketMode = data.module?.package.settings.eventTickets === true;
  const title = data.module?.name ?? data.campaign?.name;

  async function submit(action: 'ticket' | 'enter' | 'claim') {
    if (busy || !userId) return;
    setBusy(true);
    setError('');
    try {
      const { error } = await backend().rpc(
        action === 'ticket' ? 'promotion_event_ticket_state' : action === 'enter' ? 'enter_promotion_module' : 'claim_promotion_prize',
        action === 'ticket' ? { p_campaign: id, p_issue: true } : { p_campaign: id },
      );
      if (error) throw error;
      retry();
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  return <Page>
    {loading ? <LoadingAnimation label="Loading promotion" /> : null}
    {loadError || error ? <Text accessibilityRole="alert" style={styles.error}>{loadError || error}</Text> : null}
    {loadError ? <Button title="Try again" action={retry} /> : null}
    {!loading && !loadError && !title ? <Text style={styles.body}>This promotion is unavailable.</Text> : null}
    {title ? <Text style={styles.heading}>{title}</Text> : null}
    <PromotionArtwork media={data.campaign?.media?.[0]} campaignId={id} onError={(error) => setError(message(error))} />
    <Text style={styles.body}>{data.campaign?.description || data.module?.package.description}</Text>
    {data.module && !userId ? <Button title="Sign in to participate" action={() => router.push({ pathname: '/login', params: { promotion: id } })} /> : null}
    {ticketMode && data.ticket ? <View style={styles.card}>
      {data.ticket.ticket ? <>
        <Text style={styles.label}>{data.ticket.ticket.usedAt ? 'Ticket used' : 'Ticket ready'}</Text>
        <Text selectable style={styles.body}>Reference {data.ticket.ticket.id}</Text>
        <Button title="Share or save ticket" secondary action={() => void Share.share({ message: [title, data.ticket?.name, data.ticket?.email, 'Reference ' + data.ticket?.ticket?.id, data.ticket?.ticket?.usedAt ? 'Used' : 'Ready for the draw'].filter(Boolean).join('\n') }).catch((error) => setError(message(error)))} />
      </> : <Button title="Claim your ticket" disabled={busy || loading || !data.ticket.active} action={() => void submit('ticket')} />}
    </View> : null}
    {data.state ? <View style={styles.card}>
      {data.state.reasons.map((reason) => <Text key={reason} style={styles.body}>{reason}</Text>)}
      {data.state.prize ? <>
        <Text style={styles.label}>{data.state.prize.label}</Text>
        <Text style={styles.body}>Reference {data.state.prize.reference}</Text>
        <Text style={styles.body}>Claim status {data.state.prize.claimStatus.replaceAll('_', ' ')}</Text>
        {data.state.prize.claimStatus === 'won' ? <Button title="Request prize claim" disabled={busy || loading} action={() => void submit('claim')} /> : null}
      </> : <Button title="Enter promotion" disabled={busy || loading || !data.state.active || !data.state.eligible || data.state.ticket !== 'available'} action={() => void submit('enter')} />}
    </View> : null}
    {data.module && !ticketMode ? <View style={styles.card}>
      <Text style={styles.label}>Promotion rules</Text>
      {moduleRuleDescriptions(data.module.package.rules).map((rule) => <Text key={rule} style={styles.body}>{rule}</Text>)}
    </View> : null}
    <Button title="Browse products" secondary action={() => router.dismissTo('/retail')} />
  </Page>;
}
