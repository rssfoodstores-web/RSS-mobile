import { ScrollView, Text, View } from '../lib/themedNative';
import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet } from 'react-native';
import { backend, message, money } from '../lib/backend';
import { useDashboards } from '../lib/DashboardSwitcher';
import { DeviceAccessGate, leaveLockedAccountPage } from '../lib/DeviceAccessGate';
import {
  cancelTopUp, checkTopUp, findRecipient, giftBalance, giftPaymentLink, loadBanks, loadWallet,
  parseNaira, prepareGift, reserveWithdrawal, sendWithdrawal, startTopUp, verifyBank, walletPaymentLink, type Bank,
} from '../lib/customerWallet';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { usePublicData } from '../lib/publicPages';
import { useShop } from '../lib/shop';
import { Button, Field, Page, styles } from '../lib/ui';
import { calculateWithdrawalQuote, DEFAULT_WALLET_FEE_SETTINGS, normalizeWalletFeeSettings } from '../lib/walletFees';

export default function Wallet() {
  const { session, loading } = useShop();
  if (loading) return <LoadingAnimation label="Loading wallet" fullScreen />;
  if (!session) return <Redirect href="/login" />;
  return <DeviceAccessGate key={session.user.id} label="Wallet & gift cards" fullScreen onCancel={leaveLockedAccountPage}>
    <CustomerWallet userId={session.user.id} />
  </DeviceAccessGate>;
}

type Panel = 'topup' | 'cards' | 'send' | 'withdraw';
const empty = { wallet: null, cards: [], activity: [], fees: DEFAULT_WALLET_FEE_SETTINGS };

function CustomerWallet({ userId }: { userId: string }) {
  const dashboards = useDashboards(userId);
  const load = useCallback(async () => {
    const [data, setting] = await Promise.all([loadWallet(userId), backend().from('app_settings')
      .select('value').eq('key', 'wallet_fee_settings').maybeSingle()]);
    return { ...data, fees: setting.data?.value ? normalizeWalletFeeSettings(setting.data.value) : DEFAULT_WALLET_FEE_SETTINGS };
  }, [userId]);
  const { data, loading, error, retry } = usePublicData(load, empty);
  const refreshRef = useRef(retry);
  useEffect(() => { refreshRef.current = retry; }, [retry]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') refreshRef.current(); });
    return () => subscription.remove();
  }, []);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [filter, setFilter] = useState<'all' | 'wallet' | 'gift'>('all');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const [feedback, setFeedback] = useState('');
  const [errorText, setErrorText] = useState('');
  const [topup, setTopup] = useState<Awaited<ReturnType<typeof startTopUp>> | null>(null);
  const [topupOpened, setTopupOpened] = useState(false);
  const [topupAmount, setTopupAmount] = useState('');
  const [email, setEmail] = useState('');
  const [recipient, setRecipient] = useState('');
  const [giftAmount, setGiftAmount] = useState('');
  const [note, setNote] = useState('');
  const [pendingGift, setPendingGift] = useState<string | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bankFilter, setBankFilter] = useState('');
  const [bank, setBank] = useState<Bank | null>(null);
  const [account, setAccount] = useState('');
  const [accountName, setAccountName] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawalReference, setWithdrawalReference] = useState<string | null>(null);
  const giftSum = giftBalance(data.cards, userId);
  let withdrawal = null;
  try { withdrawal = calculateWithdrawalQuote(parseNaira(withdrawAmount, 100_000), data.fees); } catch {}

  async function run(action: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setFeedback('');
    setErrorText('');
    try { await action(); }
    catch (error) {
      const detail = message(error);
      setErrorText(/fetch failed|network|socketexception/i.test(detail)
        ? 'The connection was interrupted. Check recent activity before repeating a payment or transfer.'
        : detail);
      retry();
    }
    finally { active.current = false; setBusy(false); }
  }

  function choose(next: Panel) {
    setPanel(next);
    setFeedback('');
    setErrorText('');
    if (next === 'withdraw' && !banks.length) void run(async () => setBanks(await loadBanks()));
  }

  if (loading && !data.wallet && !data.cards.length && !panel) return <LoadingAnimation label="Loading wallet" fullScreen />;
  return <Page>
    <Text style={styles.heading}>Wallet & gift cards</Text>
    {dashboards.items?.some((role) => role.id === 'merchant' && role.status === 'approved') ?
      <Button title="View merchant wallet" secondary disabled={busy} action={() => router.push('/merchant-wallet')} /> : null}
    {error ? <>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <Button title="Retry wallet" secondary action={retry} />
    </> : <>
      <View style={[styles.card, wallet.balance]}>
        <Text style={styles.label}>Wallet balance</Text>
        <Text style={styles.heading}>{money(data.wallet?.balance ?? 0)}</Text>
        <View style={styles.row}>
          <Button title="Add money" disabled={busy} action={() => choose('topup')} />
          <Button title="Withdraw to bank" secondary disabled={busy || !data.wallet} action={() => choose('withdraw')} />
        </View>
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Gift card balance</Text>
        <Text style={styles.heading}>{money(giftSum)}</Text>
        <View style={styles.row}>
          <Button title="Send a gift card" secondary disabled={busy} action={() => choose('send')} />
          <Button title="My gift cards" secondary disabled={busy} action={() => choose('cards')} />
        </View>
      </View>
      {panel ? <View style={styles.card}>
        <Button title="Close section" secondary disabled={busy} action={() => setPanel(null)} />
        {panel === 'topup' ? <>
          <Text style={styles.label}>Add money</Text>
          {topup ? <>
            <Text style={styles.body}>Wallet credit {money(topup.amount)}</Text>
            <Text style={styles.body}>Payment fees {money(topup.charge - topup.amount)}</Text>
            <Text style={styles.label}>Total you’ll pay {money(topup.charge)}</Text>
            <Button title="Open Monnify checkout" disabled={busy || topupOpened} action={() => void run(async () => {
              await Linking.openURL(await walletPaymentLink(topup.reference));
              setTopupOpened(true);
            })} />
            <Button title="Check payment status" secondary disabled={busy} action={() => void run(async () => {
              setFeedback(await checkTopUp(topup.reference)); retry();
            })} />
            {!topupOpened && <Button title="Cancel top-up" secondary disabled={busy} action={() => void run(async () => {
              await cancelTopUp(topup.reference); setTopup(null); retry();
            })} />}
            {topupOpened && <Button title="Back to wallet activity" secondary disabled={busy} action={() => { setTopup(null); setTopupOpened(false); setPanel(null); retry(); }} />}
          </> : <>
            <Text style={styles.body}>Minimum top-up is ₦100. Review the fee before paying.</Text>
            <Field accessibilityLabel="Top-up amount" placeholder="Amount in naira" keyboardType="decimal-pad" value={topupAmount} onChangeText={setTopupAmount} editable={!busy} />
            <Button title="Review top-up" disabled={busy || !topupAmount} action={() => void run(async () => setTopup(await startTopUp(userId, parseNaira(topupAmount, 10_000))))} />
          </>}
        </> : null}
        {panel === 'cards' ? <>
          <Text style={styles.label}>My gift cards</Text>
          {!data.cards.length ? <Text style={styles.body}>No gift cards yet.</Text> : null}
          {data.cards.map((card) => <View key={card.id} style={wallet.entry}>
            <Text style={styles.label}>{card.recipient_id === userId ? 'Received gift card' : 'Sent gift card'} · {money(card.amount_kobo)}</Text>
            <Text style={styles.body}>{card.status} · {new Date(card.created_at).toLocaleDateString()}</Text>
            {card.recipient_id === userId && card.status === 'active' ? <>
              <Text style={styles.body}>Remaining {money(card.remaining_amount_kobo)}</Text>
              {card.code ? <Text selectable style={styles.body}>Card code {card.code}</Text> : null}
            </> : null}
            {card.recipient_id !== userId && card.recipient_email ? <Text style={styles.body}>To {card.recipient_email}</Text> : null}
            {card.message ? <Text style={styles.body}>{card.message}</Text> : null}
            {card.purchaser_id === userId && card.status === 'pending' ? <Button title="Continue gift-card payment" secondary disabled={busy}
              action={() => void run(async () => Linking.openURL(await giftPaymentLink(card.id)))} /> : null}
          </View>)}
        </> : null}
        {panel === 'send' ? <>
          <Text style={styles.label}>Send a gift card</Text>
          {!pendingGift ? <>
            <Field accessibilityLabel="Recipient email" placeholder="Recipient email" keyboardType="email-address" autoCapitalize="none"
              editable={!busy} value={email} onChangeText={(value) => { setEmail(value); setRecipient(''); }} />
            <Button title="Verify recipient" secondary disabled={busy || !email.trim()} action={() => void run(async () => setRecipient(await findRecipient(email.trim().toLowerCase())))} />
            {recipient ? <Text style={styles.body}>Verified recipient: {recipient}</Text> : null}
            <Field accessibilityLabel="Gift card amount" placeholder="Amount in naira" keyboardType="decimal-pad" value={giftAmount} onChangeText={setGiftAmount} editable={!busy} />
            <Field accessibilityLabel="Gift message" placeholder="Message (optional)" maxLength={160} value={note} onChangeText={setNote} editable={!busy} />
            <Button title="Send using RSS Wallet" disabled={busy || !recipient || !giftAmount} action={() => void run(async () => {
              await prepareGift(email.trim().toLowerCase(), parseNaira(giftAmount, 1), note, 'wallet');
              setPanel('cards'); setFeedback('Gift card sent.'); setGiftAmount(''); retry();
            })} />
            <Button title="Continue with Monnify" secondary disabled={busy || !recipient || !giftAmount} action={() => void run(async () => {
              const id = await prepareGift(email.trim().toLowerCase(), parseNaira(giftAmount, 1), note, 'direct');
              setPendingGift(id);
              await Linking.openURL(await giftPaymentLink(id));
            })} />
          </> : <>
            <Text style={styles.body}>Your pending gift card is saved under My gift cards.</Text>
            <Button title="View my gift cards" secondary disabled={busy} action={() => { setPendingGift(null); setPanel('cards'); retry(); }} />
          </>}
        </> : null}
        {panel === 'withdraw' ? <>
          <Text style={styles.label}>Withdraw to bank</Text>
          {!withdrawalReference ? <>
            <Field accessibilityLabel="Search banks" placeholder="Search banks" value={bankFilter} onChangeText={setBankFilter} editable={!busy} />
            <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
              {banks.filter((item) => item.name.toLowerCase().includes(bankFilter.toLowerCase())).map((item) =>
                <Button key={item.code} title={item.name} secondary={bank?.code !== item.code} disabled={busy} action={() => { setBank(item); setAccountName(''); }} />)}
            </ScrollView>
            {!banks.length && <Button title="Reload banks" secondary disabled={busy} action={() => void run(async () => setBanks(await loadBanks()))} />}
            {bank ? <Text style={styles.body}>{bank.name}</Text> : null}
            <Field accessibilityLabel="Bank account number" placeholder="10-digit account number" keyboardType="number-pad" maxLength={10}
              value={account} editable={!busy} onChangeText={(value) => { setAccount(value.replace(/\D/g, '')); setAccountName(''); }} />
            <Button title="Verify bank account" secondary disabled={!bank || busy || account.length !== 10} action={() => void run(async () => {
              if (bank) setAccountName(await verifyBank(bank, account));
            })} />
            {accountName ? <Text style={styles.body}>Verified account: {accountName}</Text> : null}
            <Field accessibilityLabel="Withdrawal amount" placeholder="Amount in naira (minimum ₦1,000)" keyboardType="decimal-pad"
              value={withdrawAmount} onChangeText={setWithdrawAmount} editable={!busy} />
            {withdrawal ? <>
              <Text style={styles.body}>Wallet debit {money(withdrawal.walletDebitKobo)}</Text>
              <Text style={styles.body}>Fees {money(withdrawal.processorFeeKobo + withdrawal.processorVatKobo + withdrawal.rssFeeKobo)}</Text>
              <Text style={styles.label}>Bank receives {money(withdrawal.bankReceivesKobo)}</Text>
            </> : null}
            <Button title="Confirm withdrawal" disabled={busy || !accountName || !withdrawal || !data.wallet || withdrawal.walletDebitKobo > data.wallet.balance}
              action={() => void run(async () => {
                if (!bank || !data.wallet) return;
                const reference = await reserveWithdrawal(data.wallet.id, bank, account, parseNaira(withdrawAmount, 100_000));
                setWithdrawalReference(reference);
                setFeedback(await sendWithdrawal(reference)); retry();
              })} />
          </> : <>
            <Text style={styles.body}>Withdrawal reference {withdrawalReference}</Text>
            <Text style={styles.body}>Check recent activity for the status of this withdrawal.</Text>
            <Button title="Check or resume withdrawal" secondary disabled={busy} action={() => void run(async () => { setFeedback(await sendWithdrawal(withdrawalReference)); retry(); })} />
          </>}
        </> : null}
      </View> : null}
      {busy ? <LoadingAnimation label="Processing wallet request" size={72} variant="account" /> : null}
      {feedback ? <Text accessibilityLiveRegion="polite" style={styles.body}>{feedback}</Text> : null}
      {errorText ? <Text accessibilityRole="alert" style={styles.error}>{errorText}</Text> : null}
      <Text style={styles.label}>Recent activity</Text>
      <View style={styles.row}>
        {(['all', 'wallet', 'gift'] as const).map((value) => <Button key={value}
          title={value === 'all' ? 'All' : value === 'wallet' ? 'Wallet' : 'Gift cards'} secondary={filter !== value} action={() => setFilter(value)} />)}
        <Button title="Refresh" secondary action={retry} disabled={loading || busy} />
      </View>
      {!data.activity.some((item) => filter === 'all' || item.source === filter) ? <Text style={styles.body}>No activity to show.</Text> : null}
      {data.activity.filter((item) => filter === 'all' || item.source === filter).map((item) => <View key={item.id} style={styles.card}>
        <Text style={styles.label}>{item.description || (item.source === 'gift' ? 'Gift card activity' : 'Wallet activity')}</Text>
        <Text style={styles.body}>{item.type === 'debit' ? '−' : '+'}{money(Math.abs(item.amount))} · {item.status} · {new Date(item.created_at).toLocaleDateString()}</Text>
        {item.source === 'wallet' && item.status === 'pending' && item.reference?.startsWith('WAL-') ? <Button title="Check top-up status" secondary disabled={busy}
          action={() => void run(async () => { setFeedback(await checkTopUp(item.reference!)); retry(); })} /> : null}
        {item.source === 'wallet' && item.status === 'pending' && item.reference?.startsWith('WIT-') ? <Button title="Check or resume withdrawal" secondary disabled={busy}
          action={() => void run(async () => { setFeedback(await sendWithdrawal(item.reference!)); retry(); })} /> : null}
      </View>)}
    </>}
  </Page>;
}

const wallet = StyleSheet.create({
  balance: { backgroundColor: '#fff1e2', borderColor: '#f4d4b5' },
  entry: { paddingVertical: 10, gap: 5, borderBottomWidth: 1, borderColor: '#f0ebe5' },
});
