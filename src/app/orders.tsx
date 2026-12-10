import { Text, View } from '../lib/themedNative';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { Redirect, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { backend, checkoutUrl, message, money } from '../lib/backend';
import { useShop } from '../lib/shop';
import { Button, Page, styles } from '../lib/ui';

type PaymentGroup = { order_ids: string[]; total_kobo: number };

type Order = { id: string; status: string; payment_status: string; total_amount: number; created_at: string; order_items: { quantity: number; products: { name: string } | null }[] };

const labels: Record<string, string> = {
  pending: 'Pending', paid: 'Paid', confirmed: 'Confirmed', preparing: 'Preparing',
  ready: 'Ready for pickup', picked_up: 'Picked up', in_transit: 'On the way', out_for_delivery: 'Out for delivery',
  delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled', refunded: 'Refunded', failed: 'Failed',
};

export default function Orders() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  const { session, loading } = useShop();
  const userId = session?.user.id;
  const [orders, setOrders] = useState<Order[]>([]);
  const [groups, setGroups] = useState<PaymentGroup[]>([]);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(true);
  const [paying, setPaying] = useState<string | null>(null);
  const [error, setError] = useState('');
  const activePayment = useRef(false);
  const revision = useRef(0);
  const load = useCallback(async (showLoading = true) => {
    if (!userId) return;
    const current = ++revision.current;
    if (showLoading) {
      setBusy(true);
      setError('');
    }
    const { data, error } = await backend().from('orders').select('id,status,payment_status,total_amount,created_at,order_items(quantity,products(name))')
      .eq('customer_id', userId).order('created_at', { ascending: false }).limit(50);
    if (current !== revision.current) return;
    if (error) setError(message(error));
    else {
      const rows = (data ?? []) as unknown as Order[];
      setOrders(rows);
      setError('');
      const pendingIds = rows.filter((order) => order.status === 'pending' && order.payment_status === 'pending')
        .map((order) => order.id);
      if (pendingIds.length) {
        const { data: checkoutGroups, error: checkoutError } = await backend().from('delivery_checkout_groups')
          .select('order_ids,total_kobo').eq('customer_id', userId).eq('method', 'direct').overlaps('order_ids', pendingIds);
        if (current !== revision.current) return;
        if (checkoutError) setError('Payment groups could not be loaded. Refresh order status to try again.');
        setGroups(checkoutGroups ?? []);
      } else {
        setGroups([]);
      }
      const deliveryIds = rows.filter((order) => order.status === 'out_for_delivery').map((order) => order.id);
      if (deliveryIds.length) {
        const { data: secrets, error: secretError } = await backend().from('order_delivery_secrets')
          .select('order_id,delivery_code').eq('customer_id', userId).in('order_id', deliveryIds);
        if (current !== revision.current) return;
        if (secretError) setError('Delivery codes could not be loaded. Refresh order status to try again.');
        else setCodes(Object.fromEntries((secrets ?? []).map((secret) => [secret.order_id, secret.delivery_code])));
      } else {
        setCodes({});
      }
    }
    setBusy(false);
  }, [userId]);

  useFocusEffect(useCallback(() => {
    void load();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
    });
    const interval = setInterval(() => {
      if (AppState.currentState === 'active' && !activePayment.current) void load(false);
    }, 20_000);
    return () => {
      clearInterval(interval);
      subscription.remove();
      revision.current++;
    };
  }, [load]));

  async function pay(order: Order) {
    if (!userId || activePayment.current) return;
    activePayment.current = true;
    setPaying(order.id);
    setError('');
    try {
      const client = backend();
      const { data: group, error: groupError } = await client.from('delivery_checkout_groups')
        .select('order_ids,payment_processed').eq('customer_id', userId).eq('method', 'direct')
        .contains('order_ids', [order.id]).maybeSingle();
      if (groupError) throw groupError;
      if (group?.payment_processed) {
        await load();
        return;
      }
      const paymentOrderId = group?.order_ids?.[0] ?? order.id;
      const { data: paymentOrder, error: orderError } = await client.from('orders')
        .select('status,payment_status').eq('customer_id', userId).eq('id', paymentOrderId).single();
      if (orderError) throw orderError;
      if (paymentOrder.status !== 'pending' || paymentOrder.payment_status !== 'pending') {
        await load();
        return;
      }
      const { data: items, error: itemError } = await client.from('order_items').select('product_id,quantity')
        .in('order_id', group?.order_ids ?? [paymentOrderId]);
      if (itemError || !items?.length) throw new Error('Could not check order stock.');
      const quantities = new Map<string, number>();
      for (const item of items) quantities.set(item.product_id, (quantities.get(item.product_id) ?? 0) + item.quantity);
      const { data: products, error: stockError } = await client.from('products').select('id,stock_level')
        .eq('status', 'approved').not('active_pricing_id', 'is', null).in('id', [...quantities.keys()]);
      if (stockError) throw new Error('Could not check order stock.');
      const stock = new Map((products ?? []).map((product) => [product.id, product.stock_level ?? 0]));
      if ([...quantities].some(([id, quantity]) => (stock.get(id) ?? 0) < quantity)) {
        throw new Error('One or more items are out of stock. Start a new checkout with available items.');
      }
      const key = 'rss-checkout-' + userId + '-' + paymentOrderId;
      const cached = Platform.OS === 'web' ? null : await SecureStore.getItemAsync(key);
      let url: string;
      if (cached) {
        url = checkoutUrl(cached);
      } else {
        const { data, error } = await client.functions.invoke('monnify-init', {
          body: { metadata: { type: 'order_payment', order_id: paymentOrderId } },
        });
        if (error) throw new Error('Payment could not be opened. Check your order status and try again.');
        url = checkoutUrl(data?.checkoutUrl);
        if (Platform.OS !== 'web') await SecureStore.setItemAsync(key, url);
      }
      await Linking.openURL(url);
    } catch (error) {
      setError(message(error));
    } finally {
      activePayment.current = false;
      setPaying(null);
    }
  }

  if (loading) return <LoadingAnimation label="Loading orders" variant="account" fullScreen />;
  if (!session) return <Redirect href="/" />;
  const selectedOrder = orders.find((order) => order.id === orderId);
  const displayed = [...orders].sort((a, b) => Number(b.id === orderId) - Number(a.id === orderId));
  return <Page>
    {selectedOrder?.status === 'pending' && selectedOrder.payment_status === 'pending' ? <Text style={styles.body}>Pay online, then return here to check your payment and delivery status.</Text> : null}
    <Button title={busy ? 'Checking orders…' : 'Refresh status'} secondary disabled={busy || Boolean(paying)} action={() => void load()} />
    {busy && !orders.length ? <LoadingAnimation label="Checking orders" variant="account" /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {!busy && !error && !orders.length ? <Text style={styles.body}>You have no orders yet.</Text> : null}
    {displayed.map((order) => {
      const group = groups.find((entry) => entry.order_ids.includes(order.id));
      const isPending = order.status === 'pending' && order.payment_status === 'pending';
      const canPay = isPending && (!group || group.order_ids[0] === order.id);
      return <View key={order.id} style={styles.card}>
        <Text style={styles.label}>Order #{order.id.slice(0, 8).toUpperCase()}</Text>
        <Text style={styles.body}>{new Date(order.created_at).toLocaleDateString()} · {money(order.total_amount)}</Text>
        <Text style={styles.body}>Order · {labels[order.status] ?? order.status}</Text>
        <Text style={styles.body}>Payment · {labels[order.payment_status] ?? order.payment_status}</Text>
        {order.order_items?.map((item, index) => <Text key={index} style={styles.body}>{item.quantity} × {item.products?.name ?? 'Item'}</Text>)}
        {order.status === 'out_for_delivery' && codes[order.id] ? <>
          <Text style={styles.label}>Delivery code {codes[order.id]}</Text>
          <Text style={styles.body}>Share this code when your items arrive.</Text>
        </> : null}
        {canPay ? <Button title={paying === order.id ? 'Opening payment…' : 'Pay ' + money(group?.total_kobo ?? order.total_amount) + ' online'}
          disabled={busy || Boolean(paying)} action={() => void pay(order)} /> : null}
        {isPending && !canPay ? <Text style={styles.body}>Included in the payment for order #{group?.order_ids[0].slice(0, 8).toUpperCase()}.</Text> : null}
      </View>;
    })}
  </Page>;
}
