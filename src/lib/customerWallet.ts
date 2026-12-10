import { backend, checkoutUrl } from './backend';

export type Activity = { id: string; amount: number; description: string | null; reference: string | null; created_at: string; type: string; status: string; source: 'wallet' | 'gift' };
export type GiftCard = {
  id: string; purchaser_id: string; recipient_id: string; recipient_email: string; status: string; amount_kobo: number;
  remaining_amount_kobo: number; expires_at: string | null; created_at: string; message: string | null; code: string | null;
};
export type Bank = { name: string; code: string };

export function parseNaira(text: string, minimum: number) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(text.trim())) throw new Error('Enter a valid amount in naira.');
  const amount = Math.round(Number(text.trim()) * 100);
  if (!Number.isSafeInteger(amount) || amount < minimum) throw new Error('Enter an amount that meets the minimum.');
  return amount;
}

export function giftBalance(cards: GiftCard[], userId: string) {
  return cards.filter((card) => card.recipient_id === userId && card.status === 'active' &&
    (!card.expires_at || Date.parse(card.expires_at) > Date.now()))
    .reduce((sum, card) => sum + Number(card.remaining_amount_kobo ?? 0), 0);
}

export async function loadWallet(userId: string) {
  const client = backend();
  const [wallet, gift] = await Promise.all([
    client.from('wallets').select('id,balance').eq('owner_id', userId).eq('type', 'customer').maybeSingle(),
    client.from('gift_cards').select('id,purchaser_id,recipient_id,recipient_email,status,amount_kobo,remaining_amount_kobo,expires_at,created_at,message,code')
      .or('purchaser_id.eq.' + userId + ',recipient_id.eq.' + userId).order('created_at', { ascending: false }),
  ]);
  if (wallet.error) throw wallet.error;
  if (gift.error) throw gift.error;
  const cards: GiftCard[] = gift.data ?? [];
  const transactions = wallet.data ? await client.from('wallet_transactions')
    .select('id,amount,description,reference,created_at,type,status').eq('wallet_id', wallet.data.id).order('created_at', { ascending: false }).limit(20)
    : { data: [], error: null };
  if (transactions.error) throw transactions.error;
  const activity: Activity[] = (transactions.data ?? []).map((entry) => ({ ...entry, source: 'wallet' }));
  const [ledger, gifts] = await Promise.all([
    wallet.data ? client.from('ledger_entries').select('id,amount,description,reference_id,created_at')
      .eq('wallet_id', wallet.data.id).order('created_at', { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
    cards.length ? client.from('gift_card_transactions').select('id,amount_kobo,description,reference,transaction_type,created_at')
      .in('gift_card_id', cards.map(({ id }) => id)).order('created_at', { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
  ]);
  for (const row of ledger.data ?? []) activity.push({
    ...row, id: 'ledger-' + row.id, reference: row.reference_id, status: 'success', type: row.amount < 0 ? 'debit' : 'credit', source: 'wallet',
  });
  for (const row of gifts.data ?? []) activity.push({
    id: 'gift-' + row.id, amount: row.amount_kobo, description: row.description, reference: row.reference,
    created_at: row.created_at, type: row.transaction_type, status: 'success', source: 'gift',
  });
  return { wallet: wallet.data, cards, activity: activity.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)) };
}

export async function startTopUp(userId: string, amount: number) {
  const client = backend();
  const { data: wallet, error: walletError } = await client.from('wallets').select('id').eq('id', userId).eq('owner_id', userId).eq('type', 'customer').maybeSingle();
  if (walletError) throw walletError;
  if (!wallet) {
    const { error } = await client.from('wallets').insert({ id: userId, owner_id: userId, balance: 0, type: 'customer' });
    if (error && error.code !== '23505') throw error;
  }
  const { randomUUID } = await import('expo-crypto');
  const reference = 'WAL-' + randomUUID();
  const { data, error } = await client.rpc('initiate_wallet_topup', { p_wallet_credit_kobo: amount, p_reference: reference });
  if (error) throw error;
  if (!data?.success || !Number.isSafeInteger(Number(data.total_charge_kobo))) throw new Error(data?.error ?? 'Unable to prepare wallet top-up.');
  return { reference, amount, charge: Number(data.total_charge_kobo) };
}

export async function walletPaymentLink(reference: string) {
  const { data, error } = await backend().functions.invoke('monnify-init-topup', { body: { paymentReference: reference } });
  if (error) throw error;
  return checkoutUrl(data?.checkoutUrl);
}

export async function checkTopUp(reference: string) {
  const { data, error } = await backend().functions.invoke('monnify-check-wallet-topup', { body: { paymentReference: reference } });
  if (error) throw error;
  if (data?.success === false && !data.status) throw new Error(data.error ?? 'Payment could not be verified.');
  return data?.settled === true ? 'Top-up confirmed.' : 'Payment status: ' + (data?.status ?? 'awaiting confirmation');
}

export async function cancelTopUp(reference: string) {
  const { data, error } = await backend().rpc('cancel_pending_wallet_topup', { p_reference: reference });
  if (error) throw error;
  if (data?.success === false) throw new Error(data.error ?? 'Could not cancel the top-up.');
}

export async function findRecipient(email: string) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid recipient email address.');
  const { data, error } = await backend().rpc('lookup_gift_card_recipient', { p_email: email });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error ?? 'No RSS Foods account uses that email.');
  return String(data.full_name ?? email);
}

export async function prepareGift(email: string, amount: number, note: string, method: 'wallet' | 'direct') {
  const { data, error } = await backend().rpc(
    method === 'wallet' ? 'purchase_gift_card_with_wallet' : 'create_pending_gift_card_purchase',
    { p_recipient_email: email, p_amount_kobo: amount, p_message: note.trim() || null },
  );
  if (error) throw error;
  if (!data?.success || typeof data.gift_card_id !== 'string') throw new Error(data?.error ?? 'Could not prepare this gift card.');
  return data.gift_card_id as string;
}

export async function giftPaymentLink(cardId: string) {
  const { data, error } = await backend().functions.invoke('monnify-init', {
    body: { metadata: { type: 'gift_card_purchase', gift_card_id: cardId } },
  });
  if (error) throw error;
  return checkoutUrl(data?.checkoutUrl ?? data?.checkout_url);
}

export async function loadBanks(): Promise<Bank[]> {
  const { data, error } = await backend().functions.invoke('monnify-banks');
  if (error) throw error;
  const banks: Bank[] = data?.banks ?? [];
  return banks.filter((bank) => typeof bank.name === 'string' && /^\d{3,10}$/.test(bank.code));
}

export async function verifyBank(bank: Bank, accountNumber: string) {
  if (!/^\d{10}$/.test(accountNumber)) throw new Error('Enter a 10-digit account number.');
  const { data, error } = await backend().functions.invoke('monnify-verify-account', { body: { bankCode: bank.code, accountNumber } });
  if (error) throw error;
  if (!data?.accountName) throw new Error('Could not verify this bank account.');
  return String(data.accountName);
}

export async function reserveWithdrawal(walletId: string, bank: Bank, accountNumber: string, amount: number, walletLabel = 'Customer') {
  await verifyBank(bank, accountNumber);
  const { randomUUID } = await import('expo-crypto');
  const reference = 'WIT-' + randomUUID();
  const { data, error } = await backend().rpc('initiate_wallet_withdrawal', {
    p_wallet_id: walletId, amount_kobo: amount, bank_code: bank.code, account_number: accountNumber,
    bank_name: bank.name, reference, description: walletLabel + ' wallet withdrawal to ' + bank.name,
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.error ?? 'Could not prepare withdrawal.');
  return reference;
}

export async function sendWithdrawal(reference: string) {
  const { data, error } = await backend().functions.invoke('monnify-init-withdrawal', { body: { reference } });
  if (error) throw error;
  if (data?.success === false) throw new Error(data.message ?? 'Could not submit withdrawal.');
  return typeof data?.message === 'string' ? data.message : 'Withdrawal submitted. Check recent activity for updates.';
}

export async function loadPaymentBalances(userId: string) {
  const client = backend();
  const [wallet, gifts] = await Promise.all([
    client.from('wallets').select('balance').eq('owner_id', userId).eq('type', 'customer').maybeSingle(),
    client.from('gift_cards').select('remaining_amount_kobo,expires_at').eq('recipient_id', userId).eq('status', 'active'),
  ]);
  if (wallet.error) throw wallet.error;
  if (gifts.error) throw gifts.error;
  return {
    wallet: Number(wallet.data?.balance ?? 0),
    gift: (gifts.data ?? []).filter((card) => !card.expires_at || Date.parse(card.expires_at) > Date.now())
      .reduce((sum, card) => sum + Number(card.remaining_amount_kobo ?? 0), 0),
  };
}
