import { Text, View } from '../lib/themedNative';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, router } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet } from 'react-native';
import { backend, money } from '../lib/backend';
import { useDashboards } from '../lib/DashboardSwitcher';
import { DeviceAccessGate, leaveLockedAccountPage } from '../lib/DeviceAccessGate';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { merchantResult } from '../lib/merchantMobile';
import { usePublicData } from '../lib/publicPages';
import { useShop } from '../lib/shop';
import { Button, Page, styles } from '../lib/ui';

export default function MerchantWallet() {
  const { session, loading } = useShop();
  if (loading) return <LoadingAnimation label="Loading wallet" fullScreen />;
  if (!session) return <Redirect href="/login" />;
  return <MerchantWalletAccess key={session.user.id} userId={session.user.id} />;
}

function MerchantWalletAccess({ userId }: { userId: string }) {
  const { items, error, retry } = useDashboards(userId);
  if (error && !items?.some((role) => role.id === 'merchant' && role.status === 'approved')) return <Page>
    <Text accessibilityRole="alert" style={styles.error}>Merchant access couldn’t be checked.</Text>
    <Button title="Retry" action={retry} />
  </Page>;
  if (!items) return <LoadingAnimation label="Checking merchant access" fullScreen />;
  if (!items.some((role) => role.id === 'merchant' && role.status === 'approved')) return <Page>
    <Text style={styles.heading}>Merchant wallet</Text>
    <Text style={styles.body}>This wallet is available to approved merchants.</Text>
  </Page>;
  return <DeviceAccessGate label="Merchant wallet" fullScreen onCancel={leaveLockedAccountPage}><MerchantWalletDetails userId={userId} /></DeviceAccessGate>;
}

function MerchantWalletDetails({ userId }: { userId: string }) {
  const load = useCallback(async () => {
    const db = backend();
    const wallet = merchantResult(await db.from('wallets').select('id,balance').eq('owner_id', userId).eq('type', 'merchant').maybeSingle());
    if (!wallet) return { wallet, entries: [], activityError: false };
    const [ledger, transactions] = await Promise.all([
      db.from('ledger_entries').select('id,amount,description,created_at')
        .eq('wallet_id', wallet.id).order('created_at', { ascending: false }).order('id').limit(30),
      db.from('wallet_transactions').select('id,amount,description,created_at,type,status')
        .eq('wallet_id', wallet.id).order('created_at', { ascending: false }).order('id').limit(30),
    ]);
    const entries = [
      ...(ledger.data ?? []).map((entry) => ({ ...entry, id: 'ledger-' + entry.id, status: 'success' })),
      ...(transactions.data ?? []).map((entry) => ({
        ...entry, id: 'transaction-' + entry.id, amount: entry.type === 'debit' ? -Math.abs(entry.amount) : Math.abs(entry.amount),
      })),
    ].sort((first, second) => second.created_at.localeCompare(first.created_at)).slice(0, 30);
    return { wallet, entries, activityError: Boolean(ledger.error || transactions.error) };
  }, [userId]);
  const { data, loading, error, retry } = usePublicData(load, null);
  if (!data && loading) return <LoadingAnimation label="Loading merchant wallet" fullScreen />;
  return <Page>
    {error ? <Text accessibilityRole="alert" style={styles.error}>The merchant wallet couldn’t be refreshed.</Text> : null}
    {data ? <>
      <View style={walletStyle.balanceCard}>
        <Ionicons name="wallet-outline" size={25} color="#ffca9f" />
        <Text style={walletStyle.label}>Available merchant balance</Text>
        <Text style={walletStyle.amount}>{data.wallet ? money(data.wallet.balance) : 'Wallet unavailable'}</Text>
        <Text style={walletStyle.label}>Settled store payouts are credited here.</Text>
      </View>
      <Button title="Withdraw to bank" action={() => router.push({ pathname: '/role-wallet', params: { type: 'merchant' } })} />
      <Text accessibilityRole="header" style={styles.label}>Recent wallet activity</Text>
      {data.activityError ? <Text accessibilityRole="alert" style={styles.error}>Some wallet activity couldn’t load. Try refreshing.</Text> : null}
      {!data.entries.length && !data.activityError ? <View style={styles.card}><Text style={styles.body}>No merchant wallet activity yet.</Text></View>
        : data.entries.length > 0 ? <View style={styles.card}>{data.entries.map((entry) => <View key={entry.id} style={walletStyle.entry}>
            <View style={walletStyle.details}>
              <Text style={styles.label}>{entry.description || (entry.amount < 0 ? 'Wallet debit' : 'Wallet credit')}</Text>
              <Text style={styles.body}>{new Date(entry.created_at).toLocaleDateString()}</Text>
              {entry.status && entry.status !== 'success' ? <Text style={styles.body}>{entry.status.replaceAll('_', ' ')}</Text> : null}
            </View>
            <Text style={entry.amount < 0 ? styles.label : walletStyle.credit}>
              {entry.amount > 0 ? '+' : ''}{money(entry.amount)}
            </Text>
          </View>)}</View> : null}
    </> : null}
    <Button title={loading ? 'Refreshing…' : 'Refresh merchant wallet'} secondary disabled={loading} action={retry} />
  </Page>;
}

const walletStyle = StyleSheet.create({
  balanceCard: { backgroundColor: '#282045', borderRadius: 18, padding: 18, gap: 8 },
  label: { color: '#f0e7f5', fontSize: 14 },
  amount: { color: 'white', fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9 },
  details: { flex: 1, gap: 3 },
  credit: { color: '#215d40', fontWeight: '800', fontSize: 15, fontVariant: ['tabular-nums'] },
});
