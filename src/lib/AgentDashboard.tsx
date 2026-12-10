import { Pressable, Text, View } from './themedNative';
import { useWorkspaceBack, useWorkspaceSections } from './workspaceNavigation';
import { router } from 'expo-router';
import { DeviceAccessGate } from './DeviceAccessGate';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Linking, StyleSheet } from 'react-native';
import { backend, message, money } from './backend';
import { usePublicData } from './publicPages';
import { Button, Field, styles } from './ui';
import { MerchantMessages } from './MerchantMessages';

const tabs = ['Overview', 'Orders', 'Messages', 'Pricing', 'History', 'Wallet'] as const;
const closed = ['completed', 'delivered', 'disputed', 'refunded', 'cancelled'];
const active = ['awaiting_agent_acceptance', 'awaiting_merchant_confirmation', 'processing', 'ready_for_pickup',
  'out_for_delivery', 'delivery_failed', 'rescheduled', 'return_in_transit', 'disputed'];
const dispatch = ['processing', 'ready_for_pickup', 'out_for_delivery', 'rescheduled', 'return_in_transit'];
const tabIcons = { Overview: 'grid-outline', Orders: 'receipt-outline', Messages: 'chatbubbles-outline',
  Pricing: 'pricetag-outline', History: 'time-outline', Wallet: 'wallet-outline' } as const;
const tabCopy = { Overview: 'See what needs attention and keep orders moving.',
  Orders: 'Review offers, follow merchant handoffs, and coordinate dispatch.',
  Messages: 'Talk to customers and your team about assigned orders.',
  Pricing: 'Submit market prices and review your surveys.',
  History: 'Review deliveries, cancellations, disputes, and refunds.',
  Wallet: 'Review settled commissions and withdraw your agent earnings.' };
const label = (value: string | null | undefined) => value?.replaceAll('_', ' ') || 'Unknown';
function related<T>(value: T | T[] | null | undefined): T[] {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}
type Reply<T> = { data: T; error: { message: string } | null };
function checked<T>(reply: Reply<T>) {
  if (reply.error) throw reply.error;
  return reply.data;
}
type Thread = { order_id: string; accessible_channels: ('ops' | 'customer')[]; last_message_preview: string | null;
  merchant_name: string | null; last_message_at: string | null; unread_count: number };
type Participant = { profile_id: string; role: string; full_name: string | null; phone: string | null; is_current_user: boolean };
type Chat = { id: string; sender_id: string; sender_name: string | null; body: string; created_at: string };
type Order = { id: string; status: string; payment_status: string; total_amount: number; created_at: string; agent_checkout_group_id: string | null; rider_id: string | null; agent_offer_expires_at: string | null };
const groupId = (order: Order) => order.agent_checkout_group_id ?? order.id;
const currentOffer = (order: Order) => order.status !== 'awaiting_agent_acceptance'
  || !order.agent_offer_expires_at || Date.parse(order.agent_offer_expires_at) > Date.now();
function checkouts(orders: Order[]) {
  const grouped = new Map<string, Order[]>();
  for (const order of orders) {
    const id = groupId(order);
    const members = grouped.get(id);
    if (members) members.push(order);
    else grouped.set(id, [order]);
  }
  return [...grouped.values()];
}

async function precisePosition(): Promise<Location.LocationObject> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Allow precise location access to set your working pin.');
  return new Promise((resolve, reject) => {
    let watcher: Location.LocationSubscription | undefined;
    let finished = false;
    const timeout = setTimeout(() => {
      finished = true;
      watcher?.remove();
      reject(new Error('Could not get a GPS reading within 50 metres. Try again somewhere with a clear view of the sky.'));
    }, 25_000);
    void Location.watchPositionAsync({ accuracy: Location.Accuracy.High }, (position) => {
      const { latitude, longitude, accuracy } = position.coords;
      if (finished || !Number.isFinite(latitude) || !Number.isFinite(longitude) || accuracy == null
        || !Number.isFinite(accuracy) || accuracy < 0.01 || accuracy > 50 || Math.abs(Date.now() - position.timestamp) > 15_000) return;
      finished = true;
      clearTimeout(timeout);
      watcher?.remove();
      resolve(position);
    }).then((subscription) => {
      watcher = subscription;
      if (finished) watcher.remove();
    }).catch((error) => {
      finished = true;
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function showPin(latitude?: number | null, longitude?: number | null) {
  if (latitude == null || longitude == null) return;
  void Linking.openURL(`geo:${latitude},${longitude}?q=${latitude},${longitude}`)
    .catch(() => Alert.alert('Working pin', `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`));
}

function Metric({ title, value, icon }: { title: string; value: string | number; icon: keyof typeof Ionicons.glyphMap }) {
  return <View style={agent.metric}>
    <Ionicons name={icon} size={20} color="#9a3e0c" />
    <Text style={agent.metricValue}>{value}</Text>
    <Text style={agent.metricLabel}>{title}</Text>
  </View>;
}

function OrderRow({ items, selected, onPress }: { items: Order[]; selected?: boolean; onPress: () => void }) {
  const [order] = items;
  const offered = order.status === 'awaiting_agent_acceptance';
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={({ pressed }) => [agent.orderRow, selected && agent.selectedOrder, pressed && styles.dim]}>
    <View style={agent.orderIcon}><Ionicons name={offered ? 'flash-outline' : 'receipt-outline'} size={19} color="#9a3e0c" /></View>
    <View style={agent.flex}>
      <Text style={styles.label}>#{groupId(order).slice(0, 8).toUpperCase()}</Text>
      <Text style={styles.body}>{offered ? 'New offer' : label(order.status)}{items.length > 1 ? ` · ${items.length} merchants` : ''}</Text>
      <Text style={agent.metricLabel}>{new Date(order.created_at).toLocaleDateString()} · {money(items.reduce((sum, item) => sum + item.total_amount, 0))}</Text>
      {items.length === 1 ? <MerchantProgress order={order} /> : null}
    </View>
    <Ionicons name="chevron-forward" size={19} color="#5a5471" />
  </Pressable>;
}

function MerchantProgress({ order }: { order: Order }) {
  const stage = ({
    awaiting_merchant_confirmation: 0, processing: 1, ready_for_pickup: order.rider_id ? 2 : 1,
    out_for_delivery: 3, delivered: 4, completed: 4,
  } as Record<string, number>)[order.status];
  if (stage === undefined) return null;
  const milestones = ['Merchant confirmed', 'Rider assigned', 'Picked up', 'Delivered'];
  return <View accessible accessibilityLabel={stage ? 'Last milestone: ' + milestones[stage - 1] : 'Waiting for merchant confirmation'}
    style={agent.progress}>{milestones.map((name, index) => <View key={name} style={[agent.progressStep, index < stage && agent.progressComplete]} />)}</View>;
}

export function AgentDashboard({ userId, scrollToTop, openProfile, workspaceSwitcher }: {
  userId: string; scrollToTop: () => void; openProfile: () => void; workspaceSwitcher: ReactNode;
}) {
  const sections = useWorkspaceSections<typeof tabs[number]>('Overview');
  const tab = sections.section;
  const [order, setOrder] = useState<Order | null>(null);
  const [chatOrder, setChatOrder] = useState<string | null>(null);
  const [filter, setFilter] = useState('All');
  const [page, setPage] = useState(0);
  const [fix, setFix] = useState<Location.LocationObject | null>(null);
  const [editingPin, setEditingPin] = useState(false);
  const [notice, setNotice] = useState('');
  const [capturing, setCapturing] = useState(false);
  const load = useCallback(async () => {
    const db = backend();
    let orders = db.from('orders').select('id,status,payment_status,total_amount,created_at,agent_checkout_group_id,rider_id,agent_offer_expires_at').eq('assigned_agent_id', userId);
    if (tab === 'History') orders = orders.in('status', closed);
    if (tab === 'Orders') orders = filter === 'Offers' ? orders.eq('status', 'awaiting_agent_acceptance')
      : filter === 'Merchant' ? orders.eq('status', 'awaiting_merchant_confirmation')
      : filter === 'Dispatch' ? orders.in('status', dispatch)
      : orders.in('status', active);
    const [rows, wallet, work, commissions, products, inputs] = await Promise.all([
      tab === 'Overview' || tab === 'Orders' || tab === 'History' ? orders.order('created_at', { ascending: false }).range(page * 30, page * 30 + 29) : null,
      tab === 'Overview' || tab === 'Wallet' ? db.from('wallets').select('id,balance').eq('type', 'agent').eq('owner_id', userId).maybeSingle() : null,
      tab === 'Overview' ? db.from('agent_work_settings').select('latitude,longitude,accuracy_metres,on_duty').eq('agent_id', userId).maybeSingle() : null,
      tab === 'Overview' ? db.from('orders').select('order_financials(agent_fee_total_kobo,settlement_status)').eq('assigned_agent_id', userId).limit(100) : null,
      tab === 'Pricing' || tab === 'Overview' ? db.from('products').select('id,name,price,created_at,merchant:merchant_id(full_name)').eq('status', 'pending').order('created_at', { ascending: false }).range(page * 30, page * 30 + (tab === 'Overview' ? 7 : 29)) : null,
      tab === 'Pricing' || tab === 'Overview' ? db.from('product_price_inputs').select('id,product_id,amount_kobo,notes,created_at,product:product_id(name)').eq('source', 'agent').eq('source_user_id', userId).order('created_at', { ascending: false }).limit(60) : null,
    ]);
    return { tab, page, filter, orders: rows ? checked(rows) ?? [] : [], wallet: wallet ? checked(wallet) : null,
      work: work ? checked(work) : null, commissions: commissions ? checked(commissions) ?? [] : [],
      products: products ? checked(products) ?? [] : [], inputs: inputs ? checked(inputs) ?? [] : [] };
  }, [tab, userId, page, filter]);
  const { data: result, error, loading: pending, retry } = usePublicData(load, null);
  const data = result?.tab === tab && result.page === page && result.filter === filter ? result : null;
  const loading = pending || (!data && !error);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const lock = useRef(false);
  const refreshDashboard = useRef(retry);
  useEffect(() => { refreshDashboard.current = retry; }, [retry]);
  useEffect(() => {
    if (tab !== 'Overview' && tab !== 'Orders' && tab !== 'History') return;
    const db = backend();
    const updates = db.channel(`agent-orders-${userId}`).on('postgres_changes', {
      event: '*', schema: 'public', table: 'orders', filter: `assigned_agent_id=eq.${userId}`,
    }, () => refreshDashboard.current()).subscribe();
    return () => { void db.removeChannel(updates); };
  }, [tab, userId]);
  const live = (data?.orders ?? []).filter((item) => active.includes(item.status) && currentOffer(item));
  const groupedOrders = checkouts((data?.orders ?? []).filter((item) => tab !== 'Orders' || currentOffer(item)));
  const submittedProducts = new Set(data?.inputs.map((item) => item.product_id));
  const attention = live.filter((item) => ['awaiting_agent_acceptance', 'awaiting_merchant_confirmation', 'delivery_failed', 'disputed'].includes(item.status));

  async function run(action: () => Promise<unknown>, done = retry) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setActionError('');
    try { await action(); done(); }
    catch (error) { setActionError(message(error)); }
    finally { lock.current = false; setBusy(false); }
  }

  function navigate(next: typeof tab, back = false) {
    setOrder(null);
    setPage(0);
    if (back) sections.back();
    else sections.open(next);
    setActionError('');
    scrollToTop();
  }

  function goBack() {
    if (busy) return;
    if (order) { setOrder(null); setActionError(''); scrollToTop(); }
    else if (sections.previous) navigate(sections.previous, true);
  }
  useWorkspaceBack(goBack);

  function selectOrder(item: Order) {
    setOrder(item);
    setActionError('');
    scrollToTop();
  }

  async function captureLocation() {
    setCapturing(true);
    try { setFix(await precisePosition()); }
    finally { setCapturing(false); }
  }

  async function saveLocation() {
    if (!fix) return;
    const { latitude, longitude, accuracy } = fix.coords;
    if (accuracy == null || accuracy < 0.01 || accuracy > 50 || Date.now() - fix.timestamp > 120000) {
      throw new Error('Capture a fresh location reading within 50 metres.');
    }
    checked(await backend().rpc('save_agent_working_location', {
      p_latitude: latitude, p_longitude: longitude, p_accuracy_metres: accuracy, p_captured_at: new Date(fix.timestamp).toISOString(),
    }));
    setFix(null);
    setEditingPin(false);
    setNotice('Working location saved.');
  }

  function respond(accept: boolean) {
    if (!order) return;
    const id = order.id;
    const submit = () => void run(async () => {
      const result = checked(await backend().rpc(accept ? 'accept_agent_assignment' : 'decline_agent_assignment', { p_order_id: id }));
      if (!result?.success) throw new Error(result?.error || 'The offer could not be updated.');
    }, () => { setOrder(null); retry(); });
    if (accept) submit();
    else Alert.alert('Decline assignment?', 'This offer will be removed from your queue.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Decline', style: 'destructive', onPress: submit },
    ]);
  }

  return <>
    {order || sections.previous ? <Button title={order ? 'Back to ' + tab : 'Back to ' + sections.previous}
      secondary disabled={busy} action={goBack} /> : null}
    <View style={agent.hero}>
      <View style={agent.workspaceHeader}><View style={agent.workspaceName}><Ionicons name="grid-outline" size={18} color="#ffb56f" /><Text style={agent.eyebrow}>AGENT WORKSPACE</Text></View>{workspaceSwitcher}</View>
      <View style={agent.heroContent}>
        <View style={agent.heroIcon}><Ionicons name={tabIcons[tab]} size={24} color="#ffb56f" /></View>
        <View style={agent.flex}>
          <Text style={agent.heroTitle}>{tab === 'Overview' ? 'Operations overview' : tab}</Text>
          <Text style={agent.heroBody}>{tabCopy[tab]}</Text>
        </View>
      </View>
    </View>
    <View accessibilityRole="tablist" style={agent.tabs}>{tabs.map((name) => <Pressable key={name} accessibilityRole="tab"
      accessibilityState={{ selected: tab === name, disabled: busy }} disabled={busy}
      onPress={() => navigate(name)} style={[agent.tab, tab === name && agent.activeTab]}>
      <Ionicons name={tabIcons[name]} size={18} color={tab === name ? '#9a3e0c' : '#5a5471'} />
      <Text style={[agent.tabText, tab === name && agent.activeTabText]}>{name}</Text>
    </Pressable>)}</View>
    {tab !== 'Messages' && loading ? <Text style={styles.body}>Loading {tab.toLowerCase()}…</Text> : null}
    {tab !== 'Messages' && error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
    {tab === 'Overview' && data ? <>
      <View style={styles.card}>
        <View style={agent.between}><Text style={styles.label}>Working location</Text>
          <Text style={[agent.pill, data.work?.on_duty && agent.onDuty]}>{data.work?.on_duty ? 'On duty' : 'Off duty'}</Text>
        </View>
        <Text style={styles.body}>{data.work?.latitude != null ? 'Working pin confirmed' : 'Confirm a working pin to receive nearby offers.'}</Text>
        {data.work?.latitude != null && !editingPin ? <View style={styles.row}>
          <Button title="Change pin" disabled={busy} secondary action={() => { setEditingPin(true); setNotice(''); }} />
          <Button title="View pin" secondary action={() => showPin(data.work?.latitude, data.work?.longitude)} />
          <Button title={data.work.on_duty ? 'Go off duty' : 'Go on duty'} disabled={busy || loading}
            action={() => void run(async () => {
              checked(await backend().rpc('set_agent_on_duty', { p_on_duty: !data.work?.on_duty }));
              setNotice(data.work?.on_duty ? 'You’re now off duty.' : 'You’re now on duty.');
            })} />
        </View> : <>
          <Text style={styles.body}>Capture a GPS reading within 50 metres and confirm the pin before saving.</Text>
          {fix ? <View style={agent.pin}>
            <Text style={styles.label}>Accuracy ±{Math.ceil(fix.coords.accuracy ?? 0)} metres</Text>
            <Button title="Check pin on map" secondary action={() => showPin(fix.coords.latitude, fix.coords.longitude)} />
          </View> : null}
          <View style={styles.row}>
            <Button title={capturing ? 'Finding a precise location…' : fix ? 'Capture again' : 'Use my current location'} disabled={busy} secondary={Boolean(fix)}
              action={() => { setFix(null); void run(captureLocation, () => {}); }} />
            {fix ? <Button title="Confirm working location" disabled={busy} action={() => void run(saveLocation)} /> : null}
            {editingPin ? <Button title="Cancel" disabled={busy} secondary action={() => { setFix(null); setEditingPin(false); }} /> : null}
          </View>
        </>}
        {notice ? <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text> : null}
        <Button title="Edit contact details" secondary action={openProfile} />
      </View>
      <DeviceAccessGate label="Agent earnings" autoPrompt={false}>
        <View style={agent.metrics}>
        <Metric title="Agent wallet" value={data.wallet ? money(data.wallet.balance) : 'Unavailable'} icon="wallet-outline" />
        {data.wallet ? <Button title="Withdraw to bank" action={() => router.push({ pathname: '/role-wallet', params: { type: 'agent' } })} /> : null}
        <Metric title="Recent settled commissions" value={money(data.commissions.reduce((total, row) =>
          total + related(row.order_financials).reduce((sum, item) => sum + (item.settlement_status === 'completed' ? item.agent_fee_total_kobo ?? 0 : 0), 0), 0))} icon="cash-outline" />
        </View>
      </DeviceAccessGate>
      <View style={agent.metrics}>
        <Metric title="Active checkouts" value={checkouts(live).length} icon="receipt-outline" />
        <Metric title="New offers" value={checkouts(live.filter((item) => item.status === 'awaiting_agent_acceptance')).length} icon="flash-outline" />
        <Metric title="Waiting on merchants" value={checkouts(live.filter((item) => item.status === 'awaiting_merchant_confirmation')).length} icon="storefront-outline" />
        <Metric title="Pricing queue preview" value={data.products.length} icon="pricetag-outline" />
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Needs attention now</Text>
        {!attention.length ? <Text style={styles.body}>No urgent orders in your recent queue.</Text> : null}
        {checkouts(attention).slice(0, 4).map((items) => <OrderRow key={groupId(items[0])} items={items}
          onPress={() => { setFilter('All'); navigate('Orders'); setOrder(items[0]); }} />)}
        <Button title="Open full queue" secondary action={() => { setFilter('All'); navigate('Orders'); }} />
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Live dispatch</Text>
        <Text style={styles.body}>{checkouts(live.filter((item) => ['ready_for_pickup', 'out_for_delivery'].includes(item.status))).length} checkouts ready for pickup or out for delivery</Text>
        <Button title="Open dispatch queue" secondary action={() => { setFilter('Dispatch'); navigate('Orders'); }} />
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Market pricing</Text>
        {data.products.map((product) => <Text key={product.id} style={styles.body}>{product.name} · {money(product.price)} · {submittedProducts.has(product.id) ? 'Survey submitted' : 'Needs your input'}</Text>)}
        <Button title="Open pricing" secondary action={() => navigate('Pricing')} />
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Recent closures</Text>
        {data.orders.filter((item) => closed.includes(item.status)).slice(0, 4).map((item) =>
          <Button key={item.id} title={'Order #' + item.id.slice(0, 8).toUpperCase() + ' · ' + label(item.status)}
            secondary action={() => { navigate('History'); setOrder(item); }} />)}
        <Button title="Open history" secondary action={() => navigate('History')} />
      </View>
    </> : null}
    {tab === 'Wallet' && data ? <DeviceAccessGate label="Agent wallet" autoPrompt={false}>
      <View style={styles.card}>
        <Text style={styles.label}>Agent wallet</Text>
        <Text style={styles.heading}>{data.wallet ? money(data.wallet.balance) : 'Wallet unavailable'}</Text>
        <Text style={styles.body}>Settled commissions available for withdrawal to your verified bank account.</Text>
        {data.wallet ? <Button title="Withdraw to bank" action={() => router.push({ pathname: '/role-wallet', params: { type: 'agent' } })} /> : null}
      </View>
    </DeviceAccessGate> : null}
    {(tab === 'Orders' || tab === 'History') && data ? <>
      {tab === 'Orders' ? <View style={styles.row}>{['All', 'Offers', 'Merchant', 'Dispatch'].map((name) => <Button key={name} title={name} secondary={filter !== name}
        action={() => { setFilter(name); setOrder(null); setPage(0); }} />)}</View> : null}
      {order ? <AgentOrderDetails key={order.id} order={order} userId={userId} onSelect={selectOrder} /> : null}
      {order?.status === 'awaiting_agent_acceptance' && tab === 'Orders' ? <View style={styles.row}>
        {order.agent_offer_expires_at ? <Text style={styles.body}>Offer expires {new Date(order.agent_offer_expires_at).toLocaleString()}</Text> : null}
        <Button title={currentOffer(order) ? 'Accept assignment' : 'Offer expired'} disabled={busy || !currentOffer(order)} action={() => respond(true)} />
        <Button title="Decline assignment" secondary disabled={busy} action={() => respond(false)} />
      </View> : null}
      {order && order.status !== 'awaiting_agent_acceptance' ? <View style={styles.row}>
        <Button title="Order messages" secondary action={() => { setChatOrder(order.id); navigate('Messages'); }} />
        {!order.rider_id && ['processing', 'ready_for_pickup'].includes(order.status) ? <Button title="Request rider" disabled={busy}
          action={() => void run(async () => {
            const result = checked(await backend().rpc('request_rider_for_order', { p_order_id: order.id }));
            if (!result?.success) throw new Error(result?.error || 'Could not request a rider.');
          }, () => { setOrder(null); retry(); })} /> : null}
      </View> : null}
      {tab === 'History' ? <View style={agent.metrics}>
        <Metric title="Delivered or completed" value={data.orders.filter((item) => ['delivered', 'completed'].includes(item.status)).length} icon="checkmark-circle-outline" />
        <Metric title="Exceptions on this page" value={data.orders.filter((item) => ['disputed', 'refunded', 'cancelled'].includes(item.status)).length} icon="alert-circle-outline" />
      </View> : null}
      {!groupedOrders.length && !loading ? <Text style={styles.body}>No orders in this view.</Text> : null}
      {groupedOrders.map((items) => <OrderRow key={groupId(items[0])} items={items}
        selected={Boolean(order && groupId(order) === groupId(items[0]))} onPress={() => selectOrder(items[0])} />)}
    </> : null}
    {tab === 'Pricing' && data ? <>
      <View style={agent.pricingHero}>
        <Text style={agent.eyebrow}>MARKET PRICE SURVEY</Text>
        <Text style={agent.pricingTitle}>Help merchants price with confidence.</Text>
        <Text style={agent.pricingBody}>Review the merchant’s base price, enter the current market price, and add a short note when context matters.</Text>
      </View>
      <View style={agent.metrics}>
        <Metric title="Awaiting your input on this page" value={data.products.filter((item) => !submittedProducts.has(item.id)).length} icon="pricetag-outline" />
        <Metric title="Recent submissions today" value={data.inputs.filter((item) => new Date(item.created_at).toDateString() === new Date().toDateString()).length} icon="checkmark-circle-outline" />
      </View>
      <Text style={styles.label}>Products awaiting your input</Text>
      {!data.products.length && !loading ? <Text style={styles.body}>No products awaiting survey pricing.</Text> : null}
      {data.products.map((product) => <AgentPrice key={product.id} product={product} latest={data.inputs.find((input) => input.product_id === product.id)} userId={userId} busy={busy} run={run} />)}
      <Text style={styles.label}>Recent price submissions</Text>
      {data.inputs.map((input) => <View key={input.id} style={styles.card}>
        <Text style={styles.label}>{(related(input.product)[0] as { name?: string } | undefined)?.name ?? 'Product #' + input.product_id.slice(0, 8)}</Text>
        <Text style={styles.body}>{money(input.amount_kobo)} · {new Date(input.created_at).toLocaleDateString()}</Text>
        {input.notes ? <Text style={styles.body}>{input.notes}</Text> : null}
      </View>)}
    </> : null}
    {tab === 'Messages' ? <MerchantMessages role="agent" userId={userId} initialOrder={chatOrder} /> : null}
    {data && (tab === 'Orders' || tab === 'History' || tab === 'Pricing') ? <View style={styles.row}>
      {page > 0 ? <Button title="Previous page" secondary action={() => { setPage(page - 1); setOrder(null); }} /> : null}
      {(tab === 'Pricing' ? data.products.length : data.orders.length) === 30
        ? <Button title="Next page" secondary action={() => { setPage(page + 1); setOrder(null); }} /> : null}
    </View> : null}
    {actionError ? <Text style={styles.error} accessibilityRole="alert">{actionError}</Text> : null}
    {tab !== 'Messages' ? <Button title={busy ? 'Working…' : 'Refresh dashboard'} disabled={busy || loading} secondary action={retry} /> : null}
  </>;
}

function AgentPrice({ product, latest, userId, busy, run }: { product: { id: string; name: string; price: number;
  created_at: string; merchant: { full_name: string } | { full_name: string }[] | null };
  latest?: { amount_kobo: number; notes: string | null; created_at: string };
  userId: string; busy: boolean; run: (action: () => Promise<unknown>, done?: () => void) => Promise<void> }) {
  const [amount, setAmount] = useState(latest ? String(latest.amount_kobo / 100) : '');
  const [notes, setNotes] = useState(latest?.notes ?? '');
  const [saved, setSaved] = useState(false);
  return <View style={styles.card}>
    <View style={agent.between}>
      <Text style={styles.label}>{product.name}</Text>
      <Text style={[agent.pill, latest && agent.onDuty]}>{latest ? 'Survey saved' : 'Awaiting survey'}</Text>
    </View>
    <Text style={styles.body}>{related(product.merchant)[0]?.full_name || 'RSS Merchant'}</Text>
    <View style={agent.metrics}>
      <Metric title="Merchant base price" value={money(product.price)} icon="storefront-outline" />
      <Metric title="Your latest survey" value={latest ? money(latest.amount_kobo) : 'Not submitted'} icon="pricetag-outline" />
    </View>
    <Text style={agent.metricLabel}>{latest ? 'Saved ' + new Date(latest.created_at).toLocaleDateString() : 'Queued ' + new Date(product.created_at).toLocaleDateString()}</Text>
    {latest?.notes ? <Text style={styles.body}>Latest note: {latest.notes}</Text> : null}
    <Field placeholder="Market price in naira" accessibilityLabel="Market price in naira" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
    <Field placeholder="Survey notes (optional)" accessibilityLabel="Survey notes" maxLength={500} value={notes} onChangeText={setNotes} />
    <Button title={latest ? 'Update market price' : 'Save market price'} disabled={busy || !amount.trim()} action={() => {
      setSaved(false);
      void run(async () => {
        const kobo = Math.round(Number(amount) * 100);
        if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || !Number.isSafeInteger(kobo) || kobo <= 0) throw new Error('Enter a valid market price.');
        const db = backend();
        const current = checked(await db.from('products').select('status').eq('id', product.id).maybeSingle());
        if (current?.status !== 'pending') throw new Error('This product is no longer awaiting survey pricing.');
        checked(await db.from('product_price_inputs').insert({ product_id: product.id, source: 'agent',
          source_user_id: userId, amount_kobo: kobo, notes: notes.trim() || 'Agent market survey submission' }));
        setAmount(''); setNotes(''); setSaved(true);
      });
    }} />
    {saved ? <Text style={styles.body}>Market price submitted.</Text> : null}
  </View>;
}

function AgentOrderDetails({ order, userId, onSelect }: { order: Order; userId: string; onSelect: (order: Order) => void }) {
  const load = useCallback(async () => {
    const db = backend();
    const base = checked(await db.from('orders').select('id,status,delivery_address_snapshot,contact_numbers,rider_assigned_at,pickup_verified_at,delivery_verified_at,customer:customer_id(full_name,phone),merchant:merchant_id(full_name,phone,address),rider:rider_id(full_name,phone),order_financials(agent_fee_total_kobo,settlement_status,settled_at)')
      .eq('id', order.id).eq('assigned_agent_id', userId).maybeSingle());
    if (!base) throw new Error('This order is no longer assigned to you.');
    const [items, assignments, disputes, refunds, group, notifications] = await Promise.all([
      db.from('order_items').select('id,quantity,price_per_unit,products(name)').eq('order_id', order.id),
      db.from('order_assignments').select('id,assignment_role,method,accepted_at,created_at,reason').eq('order_id', order.id).order('created_at', { ascending: false }),
      db.from('order_disputes').select('id,status,reason,resolution_notes,resolved_at').eq('order_id', order.id),
      db.from('refunds').select('id,amount_kobo,status,reason,processed_at').eq('order_id', order.id),
      order.agent_checkout_group_id ? db.from('orders').select('id,status,payment_status,total_amount,created_at,agent_checkout_group_id,rider_id,agent_offer_expires_at').eq('assigned_agent_id', userId)
        .eq('agent_checkout_group_id', order.agent_checkout_group_id) : null,
      db.from('notifications').select('id,title,message,created_at').eq('user_id', userId)
        .eq('metadata->>order_id', order.id).order('created_at', { ascending: false }).limit(25),
    ]);
    return { base, items: checked(items) ?? [], assignments: checked(assignments) ?? [], disputes: checked(disputes) ?? [],
      refunds: checked(refunds) ?? [], group: group ? checked(group) ?? [] : [], notifications: notifications.data ?? [] };
  }, [order, userId]);
  const { data, error, loading, retry } = usePublicData(load, null);
  return <View style={styles.card}>
    <Text style={styles.label}>Order #{order.id.slice(0, 8).toUpperCase()}</Text>
    <Text style={styles.body}>{label(order.status)} · Payment {label(order.payment_status)} · {money(order.total_amount)}</Text>
    <MerchantProgress order={order} />
    {loading ? <Text style={styles.body}>Loading order details…</Text> : null}
    {error ? <><Text style={styles.error}>{error}</Text><Button title="Retry order details" secondary action={retry} /></> : null}
    {data ? <>
      {data.base.status !== 'awaiting_agent_acceptance' ? (['customer', 'merchant', 'rider'] as const).map((role) => {
        const party = related(data.base[role] as unknown as { full_name: string | null; phone: string | null; address?: string } | null)[0];
        const phone = party?.phone?.replace(/[^+\d]/g, '');
        return party ? <View key={role} style={styles.row}>
          <Text style={styles.body}>{role}: {party.full_name || 'Name unavailable'} {party.address || ''}</Text>
          {phone && /^\+?\d{7,15}$/.test(phone) ? <Button title={'Call ' + role} secondary action={() => {
            void Linking.openURL('tel:' + phone).catch(() => Alert.alert('Could not open the dialer', phone));
          }} /> : null}
        </View> : null;
      }) : null}
      {data.base.delivery_address_snapshot?.address_label ? <Text style={styles.body}>Deliver to {data.base.delivery_address_snapshot.address_label}</Text> : null}
      {data.base.rider_assigned_at ? <Text style={styles.body}>Rider assigned {new Date(data.base.rider_assigned_at).toLocaleString()}</Text> : null}
      {data.base.pickup_verified_at ? <Text style={styles.body}>Pickup verified {new Date(data.base.pickup_verified_at).toLocaleString()}</Text> : null}
      {data.base.delivery_verified_at ? <Text style={styles.body}>Delivery verified {new Date(data.base.delivery_verified_at).toLocaleString()}</Text> : null}
      {data.base.status !== 'awaiting_agent_acceptance' && Array.isArray(data.base.contact_numbers) ? data.base.contact_numbers
        .filter((number): number is string => typeof number === 'string' && /^\+?\d{7,15}$/.test(number))
        .map((phone) => <Button key={phone} title={`Call ${phone}`} secondary action={() => {
          void Linking.openURL('tel:' + phone).catch(() => Alert.alert('Could not open the dialer', phone));
        }} />) : null}
      {data.items.map((line) => <Text key={line.id} style={styles.body}>{(line.products as unknown as { name: string } | null)?.name || 'Item'} × {line.quantity} · {money(line.price_per_unit)}</Text>)}
      {related(data.base.order_financials).map((fee, index) => <Text key={index} style={styles.body}>Commission {money(fee.agent_fee_total_kobo ?? 0)} · {label(fee.settlement_status)}{fee.settled_at ? ' · ' + new Date(fee.settled_at).toLocaleString() : ''}</Text>)}
      {data.assignments.length ? <Text style={styles.label}>Assignment history</Text> : null}
      {data.assignments.map((item) => <Text key={item.id} style={styles.body}>{item.assignment_role} · {item.accepted_at ? 'Accepted ' + new Date(item.accepted_at).toLocaleString() : label(item.method)}{item.reason ? ' · ' + item.reason : ''}</Text>)}
      {data.disputes.length || data.refunds.length ? <Text style={styles.label}>Disputes and refunds</Text> : null}
      {data.disputes.map((item) => <Text key={item.id} style={styles.body}>Dispute · {label(item.status)} · {item.reason} {item.resolution_notes}{item.resolved_at ? ' · ' + new Date(item.resolved_at).toLocaleString() : ''}</Text>)}
      {data.refunds.map((item) => <Text key={item.id} style={styles.body}>Refund · {money(item.amount_kobo)} · {label(item.status)} · {item.reason}{item.processed_at ? ' · ' + new Date(item.processed_at).toLocaleString() : ''}</Text>)}
      {data.group.length > 1 ? <Text style={styles.label}>Merchant orders in this checkout</Text> : null}
      {data.group.filter((item) => item.id !== order.id).map((item) => <Button key={item.id} secondary
        title={`#${item.id.slice(0, 8).toUpperCase()} · ${label(item.status)}`} action={() => onSelect(item)} />)}
      {data.notifications.length ? <Text style={styles.label}>Recent activity</Text> : null}
      {data.notifications.map((item) => <Text key={item.id} style={styles.body}>{item.title} · {item.message} · {new Date(item.created_at).toLocaleString()}</Text>)}
    </> : null}
  </View>;
}

const agent = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, backgroundColor: '#211b43', padding: 19, borderRadius: 22 },
  workspaceHeader: { position: 'absolute', top: 14, left: 19, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  workspaceName: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  heroContent: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingTop: 34 },
  heroIcon: { backgroundColor: '#3b305d', borderRadius: 14, padding: 11 },
  flex: { flex: 1 },
  eyebrow: { color: '#ffb56f', fontSize: 11, fontWeight: '800', letterSpacing: 1.3 },
  heroTitle: { color: 'white', fontSize: 26, fontWeight: '800', marginVertical: 3 },
  heroBody: { color: '#e2ddef', fontSize: 14, lineHeight: 20 },
  pricingHero: { backgroundColor: '#fff1e2', borderRadius: 18, padding: 17, gap: 6 },
  pricingTitle: { color: '#282045', fontSize: 22, lineHeight: 27, fontWeight: '800' },
  pricingBody: { color: '#645a70', fontSize: 14, lineHeight: 20 },
  tabs: { flexDirection: 'row', backgroundColor: '#f5f2fa', padding: 4, borderRadius: 15 },
  tab: { flex: 1, minHeight: 51, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 11 },
  activeTab: { backgroundColor: '#ffead8' },
  tabText: { color: '#5a5471', fontSize: 11, fontWeight: '700', textAlign: 'center' },
  activeTabText: { color: '#833808' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  pill: { alignSelf: 'flex-start', paddingVertical: 5, paddingHorizontal: 9, borderRadius: 10, overflow: 'hidden',
    backgroundColor: '#f4edf9', color: '#482e61', fontSize: 12, fontWeight: '700' },
  onDuty: { backgroundColor: '#dff5e9', color: '#145c3a' },
  pin: { backgroundColor: '#fff3e7', borderRadius: 12, padding: 12, gap: 8 },
  metrics: { flexDirection: 'row', gap: 9, flexWrap: 'wrap' },
  metric: { flexBasis: '45%', flexGrow: 1, borderWidth: 1, borderColor: '#ebe4f0', backgroundColor: '#faf8fd', borderRadius: 15, padding: 12, gap: 5 },
  metricValue: { color: '#241d3f', fontSize: 19, fontWeight: '800' },
  metricLabel: { color: '#5a5471', fontSize: 12, lineHeight: 17 },
  orderRow: { flexDirection: 'row', alignItems: 'center', gap: 11, borderWidth: 1, borderColor: '#ebe4f0', backgroundColor: 'white', borderRadius: 14, padding: 12 },
  selectedOrder: { borderColor: '#d48345', backgroundColor: '#fff4e9' },
  orderIcon: { backgroundColor: '#fff1e2', padding: 9, borderRadius: 11 },
  progress: { flexDirection: 'row', gap: 4, marginTop: 6, maxWidth: 118 },
  progressStep: { height: 4, flex: 1, borderRadius: 4, backgroundColor: '#eee8f2' },
  progressComplete: { backgroundColor: '#f58220' },
});

const messageWorkspace = StyleSheet.create({
  hero: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, backgroundColor: '#211b43', padding: 18, borderRadius: 20 },
  heroIcon: { backgroundColor: '#3b305d', borderRadius: 13, padding: 10 },
  flex: { flex: 1 },
  eyebrow: { color: '#ffbc86', fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  heroTitle: { color: 'white', fontSize: 25, fontWeight: '800', marginVertical: 3 },
  heroBody: { color: '#e2ddef', fontSize: 13, lineHeight: 18 },
  unread: { alignItems: 'center', backgroundColor: '#ffead8', borderRadius: 13, paddingHorizontal: 10, paddingVertical: 8 },
  unreadValue: { color: '#833808', fontSize: 19, fontWeight: '800' },
  unreadLabel: { color: '#833808', fontSize: 10, fontWeight: '700' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
});

export function WorkspaceMessages({ role, userId, initialOrder, scrollToTop }: {
  role: 'agent' | 'merchant' | 'rider'; userId: string; initialOrder: string | null; scrollToTop: () => void;
}) {
  const [selected, setSelected] = useState(initialOrder);
  const load = useCallback(async () => {
    const db = backend();
    const [inbox, orders] = await Promise.all([
      db.rpc('list_order_chat_threads').eq(role === 'merchant' ? 'merchant_id' : role === 'rider' ? 'rider_id' : 'agent_id', userId),
      db.from('orders').select('id').eq(role === 'merchant' ? 'merchant_id' : role === 'rider' ? 'rider_id' : 'assigned_agent_id', userId),
    ]);
    const ids = new Set((checked(orders) ?? []).map((order) => order.id));
    return ((checked(inbox) ?? []) as Thread[]).filter((item) => ids.has(item.order_id) && item.accessible_channels.length);
  }, [role, userId]);
  const { data, loading, error, retry } = usePublicData(load, []);
  const thread = data.find((item) => item.order_id === selected);
  const unread = data.reduce((total, item) => total + (item.unread_count || 0), 0);
  const audience = role === 'rider' ? 'customers, merchants, and the agent on each delivery.'
    : role === 'merchant' ? 'customers, riders, and your order team.' : 'merchants, riders, and customers.';
  return <>
    <View style={messageWorkspace.hero}>
      <View style={messageWorkspace.heroIcon}><Ionicons name="chatbubbles-outline" size={24} color="#ffbc86" /></View>
      <View style={messageWorkspace.flex}>
        <Text style={messageWorkspace.eyebrow}>DELIVERY COMMUNICATIONS</Text>
        <Text style={messageWorkspace.heroTitle}>Messages</Text>
        <Text style={messageWorkspace.heroBody}>Keep {audience}</Text>
      </View>
      <View style={messageWorkspace.unread}><Text style={messageWorkspace.unreadValue}>{unread}</Text><Text style={messageWorkspace.unreadLabel}>unread</Text></View>
    </View>
    <View style={messageWorkspace.actions}><Text style={styles.label}>{data.length ? `${data.length} conversation${data.length === 1 ? '' : 's'}` : 'Inbox'}</Text>
      <Button title="Refresh" secondary disabled={loading} action={retry} /></View>
    {loading ? <Text style={styles.body}>Loading messages…</Text> : null}
    {error ? <Text style={styles.error}>{error}</Text> : null}
    {!loading && !error && !data.length ? <Text style={styles.body}>No order conversations yet.</Text> : null}
    {thread ? <AgentChat key={thread.order_id} userId={userId} thread={thread} /> : null}
    {data.map((item) => <Pressable key={item.order_id} accessibilityRole="button" accessibilityState={{ selected: selected === item.order_id }}
      onPress={() => { setSelected(item.order_id); scrollToTop(); }} style={[agent.orderRow, selected === item.order_id && agent.selectedOrder]}>
      <View style={agent.orderIcon}><Ionicons name="chatbubble-outline" size={19} color="#9a3e0c" /></View>
      <View style={agent.flex}>
        <Text style={styles.label}>{item.merchant_name || 'Order #' + item.order_id.slice(0, 8).toUpperCase()}</Text>
        <Text style={styles.body} numberOfLines={2}>{item.last_message_preview || 'No messages yet'}</Text>
        {item.last_message_at ? <Text style={agent.metricLabel}>{new Date(item.last_message_at).toLocaleString()}</Text> : null}
      </View>
      {item.unread_count > 0 ? <Text style={agent.pill}>{item.unread_count} unread</Text> : null}
    </Pressable>)}
  </>;
}

function AgentChat({ userId, thread }: { userId: string; thread: Thread }) {
  const [channel, setChannel] = useState(thread.accessible_channels.includes('ops') ? 'ops' : thread.accessible_channels[0]);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showParticipants, setShowParticipants] = useState(false);
  const pending = useRef<{ body: string; channel: string; id: string } | null>(null);
  const lock = useRef(false);
  const load = useCallback(async () => {
    const db = backend();
    const args = { p_order_id: thread.order_id, p_channel: channel };
    const [messageResult, participantResult] = await Promise.all([
      db.rpc('get_order_chat_messages', args), db.rpc('get_order_chat_participants', args),
    ]);
    const messages = (checked(messageResult) ?? []) as Chat[];
    const ordered = [...messages].sort((a, b) => a.created_at.localeCompare(b.created_at));
    const last = ordered.at(-1);
    if (last) await db.rpc('read_order_chat_through_message', { p_order_id: thread.order_id, p_channel: channel, p_message_id: last.id });
    return { channel, ordered, participants: (participantResult.data ?? []) as Participant[] };
  }, [thread.order_id, channel]);
  const chat = usePublicData(load, null);
  const refresh = useRef(chat.retry);
  useEffect(() => { refresh.current = chat.retry; }, [chat.retry]);
  useEffect(() => {
    const db = backend();
    const updates = db.channel(`agent-chat-${thread.order_id}-${channel}`).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'order_messages', filter: `order_id=eq.${thread.order_id}`,
    }, () => refresh.current()).subscribe();
    return () => { void db.removeChannel(updates); };
  }, [thread.order_id, channel]);
  const messages = chat.data?.channel === channel ? chat.data.ordered : null;
  const participants = chat.data?.channel === channel ? chat.data.participants : [];
  async function send() {
    if (lock.current || !body.trim()) return;
    lock.current = true; setSending(true); setError('');
    try {
      const db = backend();
      const text = body.trim();
      if (!checked(await db.rpc('can_access_order_chat', { p_order_id: thread.order_id, p_channel: channel }))) throw new Error('This conversation is unavailable.');
      if (pending.current?.body !== text || pending.current.channel !== channel) pending.current = { body: text, channel, id: Crypto.randomUUID() };
      checked(await db.from('order_messages').upsert({ id: pending.current.id, order_id: thread.order_id, channel,
        sender_id: userId, body: text }, { onConflict: 'id', ignoreDuplicates: true }));
      pending.current = null;
      setBody('');
      chat.retry();
    } catch (error) { setError(message(error)); }
    finally { lock.current = false; setSending(false); }
  }
  return <View style={styles.card}>
    <Text style={styles.label}>Order #{thread.order_id.slice(0, 8).toUpperCase()}</Text>
    <View style={styles.row}>{thread.accessible_channels.map((item) => <Button key={item} title={item === 'ops' ? 'Internal team' : 'Customer chat'}
      secondary={item !== channel} disabled={sending} action={() => { setChannel(item); setBody(''); setError(''); }} />)}</View>
    <Button title="Refresh conversation" secondary action={chat.retry} disabled={chat.loading} />
    <Button title={showParticipants ? 'Hide participants' : 'View participants'} secondary action={() => setShowParticipants(!showParticipants)} />
    {showParticipants ? participants.map((person) => <View key={person.profile_id} style={agent.between}>
      <Text style={styles.body}>{person.is_current_user ? 'You' : person.full_name || label(person.role)} · {label(person.role)}</Text>
      {!person.is_current_user && person.phone && /^\+?\d{7,15}$/.test(person.phone) ? <Button title={'Call ' + label(person.role)} secondary action={() => {
        void Linking.openURL('tel:' + person.phone).catch(() => Alert.alert('Could not open the dialer'));
      }} /> : null}
    </View>) : null}
    {chat.loading ? <Text style={styles.body}>Loading conversation…</Text> : null}
    {!chat.error ? messages?.map((item) => <Text key={item.id} style={styles.body}>
      {item.sender_id === userId ? 'You' : item.sender_name || 'Participant'} · {new Date(item.created_at).toLocaleString()}{'\n'}{item.body}
    </Text>) : null}
    {chat.error || error ? <Text style={styles.error}>{chat.error || error}</Text> : null}
    <Field accessibilityLabel="Message" placeholder="Write a message" value={body} onChangeText={setBody} maxLength={2000} editable={!sending} />
    <Button title={sending ? 'Sending…' : 'Send message'} disabled={sending || !messages || !!chat.error || !body.trim()} action={() => void send()} />
  </View>;
}
