import { Text, View } from '../lib/themedNative';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { backend, message, money } from '../lib/backend';
import { DeviceAccessGate, leaveLockedAccountPage } from '../lib/DeviceAccessGate';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { loadBanks, reserveWithdrawal, sendWithdrawal, verifyBank, type Bank } from '../lib/customerWallet';
import { calculateWithdrawalQuote, DEFAULT_WALLET_FEE_SETTINGS } from '../lib/walletFees';
import { useShop } from '../lib/shop';
import { Button, Field, Page, styles } from '../lib/ui';

const roles = ['merchant', 'rider', 'agent'] as const;
type Role = typeof roles[number];

export default function RoleWallet() {
  const { session, loading } = useShop();
  const { type } = useLocalSearchParams<{ type?: string }>();
  if (loading) return <LoadingAnimation label="Loading wallet" fullScreen />;
  if (!session) return <Redirect href={{ pathname: '/login', params: { next: 'role-wallet' } }} />;
  const role = roles.includes(type as Role) ? type as Role : 'merchant';
  return <DeviceAccessGate key={session.user.id + role} label={`${role} wallet`} fullScreen onCancel={leaveLockedAccountPage}>
    <RoleWalletDetails userId={session.user.id} role={role} />
  </DeviceAccessGate>;
}

function RoleWalletDetails({ userId, role }: { userId: string; role: Role }) {
  const [wallet, setWallet] = useState<{ id: string; balance: number } | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [bank, setBank] = useState<Bank | null>(null);
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState('');
  const [accountName, setAccountName] = useState('');
  const [bankSearch, setBankSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    const { data, error: walletError } = await backend().from('wallets').select('id,balance').eq('owner_id', userId).eq('type', role).maybeSingle();
    if (walletError) throw walletError;
    setWallet(data ? { id: data.id, balance: Number(data.balance) } : null);
    return data;
  }, [role, userId]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { void load().finally(() => setLoading(false)); }, [load]);
  const quote = useMemo(() => { try { return calculateWithdrawalQuote(Math.round(Number(amount) * 100), DEFAULT_WALLET_FEE_SETTINGS); } catch { return null; } }, [amount]);
  const visibleBanks = banks.filter((item) => item.name.toLowerCase().includes(bankSearch.toLowerCase())).slice(0, 12);
  async function start() {
    if (!wallet || !bank || !quote || !account || !accountName) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const reference = await reserveWithdrawal(wallet.id, bank, account, quote.walletDebitKobo, role[0].toUpperCase() + role.slice(1));
      setNotice(await sendWithdrawal(reference));
      setAmount('');
      await load();
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  if (loading) return <LoadingAnimation label={`Loading ${role} wallet`} fullScreen />;
  return <Page>
    <Text style={styles.heading}>{role[0].toUpperCase() + role.slice(1)} wallet</Text>
    <Text style={styles.body}>Withdraw settled earnings to a verified Nigerian bank account.</Text>
    <View style={walletStyle.balance}><Text style={walletStyle.balanceLabel}>Available balance</Text><Text style={walletStyle.balanceValue}>{wallet ? money(wallet.balance) : 'Wallet unavailable'}</Text></View>
    {!wallet ? <Text style={styles.body}>This wallet is not available yet.</Text> : <View style={styles.card}>
      <Text style={styles.label}>Withdrawal amount</Text>
      <Field accessibilityLabel="Withdrawal amount" placeholder="Amount in naira (minimum ₦1,000)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} editable={!busy} />
      {quote ? <Text style={styles.body}>Bank receives {money(quote.bankReceivesKobo)} after fees.</Text> : null}
      <Text style={styles.label}>Bank account number</Text>
      <Field accessibilityLabel="Bank account number" placeholder="10-digit account number" keyboardType="number-pad" value={account} onChangeText={(value) => { setAccount(value.replace(/\D/g, '').slice(0, 10)); setAccountName(''); }} editable={!busy} />
      <Button title={accountName ? `Verified: ${accountName}` : 'Verify bank account'} secondary
        disabled={busy || !bank || account.length !== 10} action={() => void (async () => {
          if (!bank) return;
          setBusy(true); setError(''); setNotice('');
          try { setAccountName(await verifyBank(bank, account)); setNotice('Bank account verified.'); }
          catch (cause) { setAccountName(''); setError(message(cause)); }
          finally { setBusy(false); }
        })()} />
      <Text style={styles.label}>Bank</Text>
      <Button title={bank ? bank.name : 'Choose bank'} secondary disabled={busy} action={async () => { setOpen(!open); if (!banks.length) { try { setBanks(await loadBanks()); } catch (cause) { setError(message(cause)); } } }} />
      {open ? <View style={walletStyle.bankList}><Field accessibilityLabel="Search banks" placeholder="Search banks" value={bankSearch} onChangeText={setBankSearch} editable={!busy} />{visibleBanks.map((item) => <Button key={item.code} title={item.name} secondary={bank?.code !== item.code} disabled={busy} action={() => { setBank(item); setAccountName(''); setOpen(false); }} />)}</View> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
      <Button title={busy ? 'Submitting…' : 'Withdraw to bank'} disabled={busy || !bank || !accountName || account.length !== 10 || !quote || !wallet || quote.walletDebitKobo > wallet.balance} action={() => void start()} />
    </View>}
    <Button title="Back to dashboard" secondary action={() => router.back()} />
  </Page>;
}

const walletStyle = StyleSheet.create({
  balance: { backgroundColor: '#282045', borderRadius: 18, padding: 18, gap: 6 },
  balanceLabel: { color: '#f0e7f5', fontSize: 14 },
  balanceValue: { color: 'white', fontSize: 29, fontWeight: '800' },
  bankList: { gap: 8, maxHeight: 420 },
});
