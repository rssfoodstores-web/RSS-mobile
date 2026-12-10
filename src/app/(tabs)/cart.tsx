import { Pressable, Text, View } from '../../lib/themedNative';
import { LoadingAnimation } from '../../lib/LoadingAnimation';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Platform, StyleSheet } from 'react-native';
import { addStoreDetails, loadDeliveryRates, type DeliveryRates } from '../../lib/catalog';
import { backend, message, money, type Product } from '../../lib/backend';
import { loadPaymentBalances } from '../../lib/customerWallet';
import { DeviceAccessGate } from '../../lib/DeviceAccessGate';
import { setQuantity } from '../../lib/cart';
import { isValidE164PhoneNumber, normalizePhoneNumber } from '../../lib/phone';
import { useShop } from '../../lib/shop';
import { Button, Field, Page, styles } from '../../lib/ui';

type Quote = { subtotal: number; fee: number; groups: { merchant_id: string; store_name: string; subtotal: number; fee: number; items: { product_id: string; price: number }[] }[] };

export default function Cart() {
  const { session, loading, address, guestLocation, setDeliveryPicker, lines, setLines } = useShop();
  const userId = session?.user.id;
  const [method, setMethod] = useState<'direct' | 'wallet' | 'gift'>('direct');
  const [balances, setBalances] = useState<{ userId: string; wallet: number; gift: number } | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [quoted, setQuoted] = useState<{ key: string; quote: Quote } | null>(null);
  const destination = address ?? guestLocation;
  const [distanceData, setDistanceData] = useState<{ key: string; rows: Product[]; rates: DeliveryRates } | null>(null);
  const [quoteTick, setQuoteTick] = useState(0);
  const [quoteIssue, setQuoteIssue] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [inventory, setInventory] = useState<{ key: string; error: string } | null>(null);
  const [stockRevision, setStockRevision] = useState(0);
  const [error, setError] = useState('');
  const active = useRef(false);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const items = lines.map(({ product, quantity }) => ({ product_id: product.id, quantity }));
  const serializedItems = JSON.stringify(items);
  const key = JSON.stringify([address?.id, serializedItems, lines.map(({ product }) => product.price), quoteTick]);
  const quote = quoted?.key === key ? quoted.quote : null;
  const contact = normalizePhoneNumber(phone ?? session?.user.phone ?? '');
  const productIds = items.map((item) => item.product_id).sort().join(',');
  const inventoryKey = JSON.stringify([productIds, stockRevision]);
  const checking = Boolean(productIds) && inventory?.key !== inventoryKey;
  const inventoryError = inventory?.key === inventoryKey ? inventory.error : '';
  const unavailable = lines.some(({ product, quantity }) => !(product.stock_level >= quantity));
  const estimated = lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
  const profilePhone = session?.user.phone;
  const total = quote ? quote.subtotal + quote.fee : null;
  const balance = method !== 'direct' && balances && balances.userId === userId ? balances[method] : null;
  const paymentUnavailable = method !== 'direct' && (balance === null || total === null || balance < total);

  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let active = true;
    void loadPaymentBalances(userId).then((value) => {
      if (active) setBalances({ ...value, userId });
    }).catch(() => { if (active) setBalances(null); });
    return () => { active = false; };
  }, [userId]));

  useFocusEffect(useCallback(() => {
    if (!productIds) return;
    let focused = true;
    setInventory(null);
    void (async () => {
      try {
        const { data, error } = await backend().from('products').select('id,name,image_url,price,stock_level,merchant_id')
          .eq('status', 'approved').not('active_pricing_id', 'is', null).in('id', productIds.split(','));
        if (error) throw error;
        if (!focused) return;
        const byId = new Map((data ?? []).map((row) => [row.id, row]));
        setLines((current) => current.map((line) => {
          const latest = byId.get(line.product.id);
          return { ...line, product: { ...line.product, ...(latest ?? { stock_level: 0 }) } };
        }));
        setInventory({ key: inventoryKey, error: '' });
      } catch {
        if (focused) setInventory({ key: inventoryKey, error: 'Stock could not be checked. Try again before paying.' });
      }
    })();
    return () => { focused = false; };
  }, [inventoryKey, productIds, setLines]));

  const distanceKey = JSON.stringify([destination?.id, productIds]);
  const distances = distanceData?.key === distanceKey ? distanceData : null;
  const productById = new Map(distances?.rows.map((item) => [item.id, item]));
  const stores = new Map(distances?.rows.filter((item) => item.merchant_id).map((item) => [item.merchant_id, item]));
  const distanceLabel = (distance: number) => distance < 0.1 ? 'Under 100 m' : distance.toFixed(1) + ' km';
  const problem = quoteIssue?.key === key ? quoteIssue.text : '';
  const addressId = address?.id;

  useEffect(() => {
    if (!destination || !productIds) return;
    let active = true;
    const client = backend();
    void Promise.all([
      client.from('products').select('id,name,image_url,price,stock_level,merchant_id').in('id', productIds.split(',')),
      loadDeliveryRates(),
    ]).then(async ([{ data, error }, rates]) => {
      if (error) throw error;
      const rows = await addStoreDetails((data ?? []).map((item) => ({ ...item, total_count: 0 })), destination);
      if (active) setDistanceData({ key: distanceKey, rows, rates });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [destination, distanceKey, productIds]);

  useEffect(() => {
    if (!addressId || !productIds || checking || unavailable || inventoryError) return;
    let active = true;
    void Promise.resolve(backend().rpc('delivery_checkout_plan', { p_address_id: addressId, p_items: JSON.parse(serializedItems) }))
      .then(({ data, error }) => {
        if (!active) return;
        if (error) throw error;
        const groups: Quote['groups'] = data ?? [];
        if (!groups.length) throw new Error('Delivery could not be priced for this cart.');
        setQuoted({ key, quote: {
          groups,
          subtotal: groups.reduce((sum, group) => sum + Number(group.subtotal), 0),
          fee: groups.reduce((sum, group) => sum + Number(group.fee), 0),
        } });
      }).catch((error) => {
        if (active) {
          const detail = message(error);
          setQuoteIssue({ key, text: /fetch failed|network|socketexception/i.test(detail)
            ? 'Could not get the delivery quote. Check your connection and retry.' : detail });
        }
      });
    return () => { active = false; };
  }, [addressId, checking, unavailable, inventoryError, key, productIds, serializedItems]);

  function updateQuantity(id: string, change: number) {
    setError('');
    setQuoted(null);
    setLines((current) => {
      const currentQuantity = current.find((line) => line.product.id === id)?.quantity ?? 0;
      return setQuantity(current, id, change === 0 ? 0 : currentQuantity + change);
    });
  }

  async function submit() {
    if (!session || !address || !quote || !items.length || checking || unavailable || inventoryError || paymentUnavailable || active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      const client = backend();
      if (!isValidE164PhoneNumber(contact)) throw new Error('Enter a valid delivery phone number.');
      const { CryptoDigestAlgorithm, digestStringAsync, randomUUID } = await import('expo-crypto');
      const attemptKey = JSON.stringify([address.id, serializedItems, contact, quote.subtotal, quote.fee]);
      const storageKey = Platform.OS === 'web' ? null : 'rss-attempt-' + await digestStringAsync(
        CryptoDigestAlgorithm.SHA256, JSON.stringify([session.user.id, attemptKey]),
      );
      if (attempt.current?.key !== attemptKey) {
        const saved = storageKey ? await SecureStore.getItemAsync(storageKey) : null;
        const id = saved ?? randomUUID();
        if (storageKey && !saved) await SecureStore.setItemAsync(storageKey, id);
        attempt.current = { key: attemptKey, id };
      }
      const { data, error } = await client.rpc('checkout_delivery_address', {
        p_address_id: address.id, p_items: items, p_quoted_fee: quote.fee, p_quoted_subtotal: quote.subtotal,
        p_contacts: [contact], p_method: method, p_points: 0, p_attempt_id: attempt.current.id,
      });
      if (error) throw error;
      if (!data?.success || typeof data.order_id !== 'string') {
        setQuoteTick((value) => value + 1);
        setStockRevision((value) => value + 1);
        throw new Error(data?.error ?? 'Checkout could not be started.');
      }
      setLines((current) => current.flatMap((line) => {
        const ordered = items.find((item) => item.product_id === line.product.id)?.quantity ?? 0;
        return line.quantity > ordered ? [{ ...line, quantity: line.quantity - ordered }] : [];
      }));
      attempt.current = null;
      router.replace({ pathname: '/orders', params: { orderId: data.order_id } });
      if (storageKey) void SecureStore.deleteItemAsync(storageKey).catch(() => undefined);
    } catch (error) {
      const detail = message(error);
      setError(/fetch failed|network request failed|socketexception/i.test(detail)
        ? 'Could not reach RSS Foods. Check your connection and try again.'
        : detail);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  if (loading) return <LoadingAnimation label="Loading cart" variant="cart" fullScreen />;

  return <Page>
    {!lines.length ? <View style={cart.empty}>
      <Ionicons name="basket-outline" size={44} color="#a54400" />
      <Text style={styles.heading}>Your cart is empty</Text>
      <Button title="Browse products" action={() => router.navigate('/')} />
    </View> : null}
    {lines.length > 0 ? <Button title={destination ? 'Deliver to ' + destination.label : 'Choose a delivery location'}
      secondary disabled={busy} action={() => setDeliveryPicker('cart')} /> : null}
    {lines.map(({ product, quantity }) => {
      const storeProduct = productById.get(product.id);
      const delivery = quote?.groups.find((group) => group.items.some((item) => item.product_id === product.id));
      const price = delivery?.items.find((item) => item.product_id === product.id)?.price ?? product.price;
      return <View style={styles.card} key={product.id}>
      <View style={cart.item}>
        {product.image_url ? <Image source={{ uri: product.image_url }} style={cart.thumbnail} /> : null}
        <View style={cart.details}>
          <Text style={styles.label}>{product.name}</Text>
          <Text style={styles.body}>{money(price)} each</Text>
        </View>
        <Text style={styles.label}>{money(price * quantity)}</Text>
      </View>
      {storeProduct?.distance_km != null ? <Text style={styles.body}>{storeProduct.storeName ? storeProduct.storeName + ' · ' : ''}{distanceLabel(storeProduct.distance_km)} away</Text> : null}
      {product.stock_level < quantity ? <Text style={styles.error}>
        {product.stock_level > 0 ? 'Only ' + product.stock_level + ' available. Reduce the quantity to continue.' : 'Out of stock. Remove this item to continue.'}
      </Text> : null}
      <View style={cart.actions}>
        <View style={cart.quantity}>
          <QuantityButton icon="remove" label={'Decrease quantity of ' + product.name} disabled={busy || quantity === 1} action={() => updateQuantity(product.id, -1)} />
          <Text style={styles.label}>{quantity}</Text>
          <QuantityButton icon="add" label={'Increase quantity of ' + product.name} disabled={busy || quantity >= product.stock_level} action={() => updateQuantity(product.id, 1)} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={'Remove ' + product.name} disabled={busy}
          onPress={() => updateQuantity(product.id, 0)} style={cart.remove}>
          <Text style={styles.link}>Remove</Text>
        </Pressable>
      </View>
      </View>;
    })}
    {lines.length ? <View style={styles.card}>
      <Text style={styles.label}>Order summary</Text>
      {!quote ? <Text style={styles.body}>Estimated subtotal {money(estimated)}</Text> : null}
      {!quote && distances ? [...stores.values()].map((store) => store.distance_km == null ? null :
        <Text key={store.merchant_id} style={styles.body}>
          {store.storeName || 'Store'} · {distanceLabel(store.distance_km)} · Est. delivery {money(
            distances.rates.baseFareKobo + Math.round(store.distance_km * distances.rates.distanceRateKoboPerKm),
          )}
        </Text>) : null}
      {!quote && !destination ? <Text style={styles.body}>Choose a location to see distance and delivery costs.</Text> : null}
      {!quote && address && !checking && !problem && !unavailable ? <Text style={styles.body}>Calculating delivery…</Text> : null}
      {problem ? <><Text accessibilityRole="alert" style={styles.error}>{problem}</Text>
        <Button title="Retry delivery quote" secondary action={() => setQuoteTick((value) => value + 1)} /></> : null}
      {checking ? <Text style={styles.body}>Checking stock…</Text> : null}
      {inventoryError ? <><Text style={styles.error}>{inventoryError}</Text><Button title="Retry stock check" secondary action={() => setStockRevision((value) => value + 1)} /></> : null}
      {quote ? <>
        {quote.groups.map((group) => {
          const distance = stores.get(group.merchant_id)?.distance_km;
          return <Text key={group.merchant_id} style={styles.body}>
            {group.store_name}{distance == null ? '' : ' · ' + distanceLabel(distance)} · Delivery {money(group.fee)}
          </Text>;
        })}
        <Text style={styles.body}>Items {money(quote.subtotal)}</Text>
        <Text style={styles.body}>Delivery {money(quote.fee)}</Text>
        <Text style={styles.label}>Total to pay {money(quote.subtotal + quote.fee)}</Text>
      </> : null}
    </View> : null}
    {lines.length && !session ? <Button title="Sign in to check out" action={() => router.push({ pathname: '/login', params: { next: 'cart' } })} /> : null}
    {lines.length && session ? <>
      {!address && guestLocation ? <Button title="Confirm a saved delivery address" secondary action={() => router.push({ pathname: '/address', params: { next: 'cart' } })} /> : null}
      {address ? <Text style={styles.body}>{address.address}</Text> : null}
      <Field accessibilityLabel="Delivery phone number" placeholder="Delivery phone number" keyboardType="phone-pad" autoComplete="tel"
        editable={!busy} value={phone ?? profilePhone ?? ''} onChangeText={setPhone} />
      {quote ? <View style={styles.card}>
        <Text style={styles.label}>Payment method</Text>
        <Button title="Pay online" secondary={method !== 'direct'} disabled={busy} action={() => { setMethod('direct'); setError(''); }} />
        <DeviceAccessGate key={userId} label="Wallet payments" autoPrompt={false}>
          <View style={cart.walletMethods}>
            {([['RSS Wallet', 'wallet'], ['Gift card balance', 'gift']] as const).map(([label, value]) => {
              const available = balances && balances.userId === userId ? balances[value] : null;
              return <Button key={value} title={label + (available == null ? '' : ' · ' + money(available))}
                secondary={method !== value} disabled={busy} action={() => { setMethod(value); setError(''); }} />;
            })}
            {paymentUnavailable ? <Text style={styles.body}>Your selected balance is unavailable or too low for this order.</Text> : null}
            {method !== 'direct' ? <Button title={busy ? 'Please wait…' : 'Pay ' + money(quote.subtotal + quote.fee)}
              disabled={busy || checking || unavailable || Boolean(inventoryError) || paymentUnavailable || !address}
              action={() => void submit()} /> : null}
          </View>
        </DeviceAccessGate>
      </View> : null}
      {method === 'direct' || !quote ? <Button title={busy ? 'Please wait…' : quote ? 'Continue to payment' : 'Waiting for delivery quote'}
        disabled={busy || checking || unavailable || Boolean(inventoryError) || paymentUnavailable || !address || !quote}
        action={() => void submit()} /> : null}
    </> : null}
    {busy ? <LoadingAnimation label="Preparing checkout" variant="cart" size={96} /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </Page>;
}

function QuantityButton({ label, icon, disabled, action }: {
  label: string; icon: 'add' | 'remove'; disabled: boolean; action: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={action}
    style={[cart.step, disabled && styles.dim]}>
    <Ionicons name={icon} size={20} color="#573018" />
  </Pressable>;
}

const cart = StyleSheet.create({
  walletMethods: { gap: 10 },
  empty: { alignItems: 'center', paddingVertical: 36, gap: 16 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumbnail: { width: 54, height: 54, borderRadius: 8, backgroundColor: '#f6f3ef' },
  details: { flex: 1, gap: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  quantity: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff1e2', borderRadius: 10 },
  remove: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
});
