import { Pressable, Text, View } from './themedNative';
import { useWorkspaceBack, useWorkspaceSections } from './workspaceNavigation';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Linking, StyleSheet } from 'react-native';
import { MerchantMessages } from './MerchantMessages';
import { DeviceAccessGate } from './DeviceAccessGate';
import { backend, message, money } from './backend';
import { MerchantProducts, MerchantLocation, MerchantReferrals } from './MerchantStore';
import { merchantRelation, merchantResult } from './merchantMobile';
import { usePublicData } from './publicPages';
import { Button, Field, styles } from './ui';

const tabs = [
  ['Overview', 'grid-outline'], ['Orders', 'receipt-outline'], ['Products', 'basket-outline'],
  ['Messages', 'chatbubbles-outline'], ['Transactions', 'wallet-outline'],
] as const;
type Screen = typeof tabs[number][0] | 'Store location' | 'Referrals';
const past = ['completed', 'delivered', 'cancelled', 'refunded', 'returned_to_merchant'];
const formatStatus = (status?: string | null) => status?.replaceAll('_', ' ') || 'Unavailable';
const number = (id: string) => '#' + id.slice(0, 8).toUpperCase();
const date = (value: string) => new Date(value).toLocaleDateString();
const confirmation = 'awaiting_merchant_confirmation';
const orderFields = 'id,status,payment_status,created_at,rider_id,total_amount';
type Order = { id: string; status: string | null; payment_status: string | null; created_at: string; rider_id: string | null; total_amount: number };

function orderStep(order: Pick<Order, 'status' | 'rider_id'>) {
  if (order.status === confirmation) return { title: 'Confirm order', detail: 'Check that you can prepare every item.', icon: 'alert-circle-outline' } as const;
  if (order.status === 'ready_for_pickup' && order.rider_id) return { title: 'Verify pickup', detail: 'Ask the assigned rider for their pickup code before handing over the order.', icon: 'bicycle-outline' } as const;
  if (!order.rider_id && (order.status === 'processing' || order.status === 'ready_for_pickup')) {
    return { title: 'Request a rider', detail: 'Request a rider when the order is ready for collection.', icon: 'bicycle-outline' } as const;
  }
  return null;
}

const orderStatus = (status: string | null) => status === confirmation ? 'Awaiting confirmation'
  : status === 'processing' ? 'Preparing' : formatStatus(status).replace(/^./, (first) => first.toUpperCase());
const paymentStatus = (status: string | null) => status === 'paid' ? 'Paid' : status ? 'Payment ' + formatStatus(status) : 'Payment status unavailable';

export function MerchantDashboard({ userId, scrollToTop, workspaceSwitcher }: {
  userId: string; scrollToTop: () => void; workspaceSwitcher: ReactNode;
}) {
  const sections = useWorkspaceSections<Screen>('Overview');
  const screen = sections.section;
  const [orderId, setOrderId] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [productId, setProductId] = useState<string | null>(null);
  const [view, setView] = useState<'active' | 'past'>('active');
  const [page, setPage] = useState(0);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const actionLock = useRef(false);
  const load = useCallback(async () => {
    const db = backend();
    const orderQuery = () => db.from('orders').select(orderFields, { count: 'exact' }).eq('merchant_id', userId);
    if (screen === 'Overview') {
      const [pickups, priority, unread, stock, alerts] = await Promise.all([
        orderQuery().eq('status', 'ready_for_pickup').not('rider_id', 'is', null).order('created_at', { ascending: false }).limit(24),
        orderQuery().eq('status', confirmation).order('created_at', { ascending: false }).limit(1),
        db.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('type', 'order_message')
          .or('read.is.null,read.eq.false').or('action_url.eq./merchant/messages,action_url.like./merchant/messages?*'),
        db.from('products').select('id,name', { count: 'exact' }).eq('merchant_id', userId).eq('status', 'approved')
          .or('stock_level.lte.0,stock_level.is.null').order('created_at', { ascending: false, nullsFirst: false }).order('id').limit(5),
        db.from('notifications').select('id,message,metadata').eq('user_id', userId).eq('type', 'product_out_of_stock')
          .or('read.is.null,read.eq.false').order('created_at', { ascending: false }).limit(10),
      ]);
      return { screen, view, page, orders: merchantResult(pickups) ?? [], count: priority.count ?? 0, next: merchantResult(priority)?.[0]?.id ?? null,
        pickupCount: pickups.count ?? pickups.data?.length ?? 0,
        unread: unread.count ?? 0, soldOut: stock.data ?? [], soldOutCount: stock.count ?? 0,
        stockAlerts: alerts.data ?? [], inventoryUnavailable: Boolean(stock.error || alerts.error) };
    }
    if (screen !== 'Orders') return null;
    const orders = orderQuery();
    const range = (query: typeof orders) => query.order('created_at', { ascending: false }).order('id').range(page * 12, page * 12 + 11);
    if (view === 'past') {
      const pastOrders = await range(orders.in('status', past));
      return { screen, view, page, orders: merchantResult(pastOrders) ?? [], count: pastOrders.count ?? 0, next: null, unread: 0 };
    }
    const [urgent, ongoing] = await Promise.all([
      range(orders.eq('status', confirmation)),
      range(orderQuery().not('status', 'in', '(' + past.join(',') + ')').neq('status', confirmation)),
    ]);
    return { screen, view, page, orders: [...(merchantResult(urgent) ?? []), ...(merchantResult(ongoing) ?? [])],
      count: Math.max(urgent.count ?? 0, ongoing.count ?? 0), next: null, unread: 0 };
  }, [page, screen, userId, view]);
  const query = usePublicData(load, null);
  const data = query.data?.screen === screen && query.data.view === view && query.data.page === page ? query.data : null;
  const reload = useRef(query.retry);
  useEffect(() => { reload.current = query.retry; }, [query.retry]);
  useEffect(() => {
    const db = backend();
    const subscription = db.channel('merchant-mobile-' + userId).on('postgres_changes', {
      event: '*', schema: 'public', table: 'orders', filter: 'merchant_id=eq.' + userId,
    }, () => reload.current()).on('postgres_changes', {
      event: '*', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + userId,
    }, () => reload.current()).subscribe();
    return () => { void db.removeChannel(subscription); };
  }, [userId]);

  function navigate(next: Screen, id: string | null = null, back = false) {
    if (working) return;
    if (back) sections.back();
    else sections.open(next);
    setOrderId(next === 'Orders' || next === 'Overview' ? id : null);
    setChatId(next === 'Messages' ? id : null);
    setProductId(next === 'Products' ? id : null);
    setPage(0);
    setNotice('');
    setActionError('');
    scrollToTop();
  }

  function goBack() {
    if (working) return;
    if (orderId) { setOrderId(null); setActionError(''); scrollToTop(); }
    else if (sections.previous) navigate(sections.previous, null, true);
  }
  useWorkspaceBack(goBack);

  async function runOrder(id: string, action: 'verify_pickup' | 'request_rider_for_order' | 'confirm_merchant_order', code?: string) {
    if (actionLock.current) return;
    actionLock.current = true;
    setWorking(true);
    setNotice('');
    setActionError('');
    try {
      const result = merchantResult(await backend().rpc(action, {
        p_order_id: id, ...(action === 'verify_pickup' ? { p_pickup_code: code } : {}),
      }));
      if (!result?.success) throw new Error(result?.error || 'The order could not be updated.');
      setNotice(action === 'verify_pickup' ? 'Pickup verified.' : action === 'request_rider_for_order' ? 'Rider request opened.' : 'Order confirmed.');
      setOrderId(null);
      query.retry();
    } catch (error) { setActionError(message(error)); }
    finally { actionLock.current = false; setWorking(false); }
  }

  function openOrder(id: string) {
    setOrderId(id);
    setActionError('');
    scrollToTop();
  }
  function selectOrderView(next: typeof view) {
    setView(next);
    setPage(0);
    setOrderId(null);
    setActionError('');
  }
  const orderList = (orders: Order[]) => orders.map((order) => {
    const step = orderStep(order);
    return <Pressable key={order.id} accessibilityRole="button" disabled={working} onPress={() => openOrder(order.id)} style={design.orderCard}>
      <View style={design.workspace}>
        <View style={design.workspaceName}><Icon name={step?.icon ?? 'receipt-outline'} />
          <View><Text style={styles.label}>Order {number(order.id)}</Text><Text style={design.small}>{date(order.created_at)}</Text></View>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#775544" />
      </View>
      <View style={design.orderSummary}>
        <Text style={design.statusTag}>{orderStatus(order.status)}</Text>
        <Text style={[design.statusTag, order.payment_status === 'paid' && design.paidTag]}>{paymentStatus(order.payment_status)}</Text>
        <Text style={design.orderAmount}>{money(order.total_amount)}</Text>
      </View>
      {step ? <Text style={styles.link}>{step.title} ›</Text> : null}
    </Pressable>;
  });
  const showingOrder = (screen === 'Orders' || screen === 'Overview') && orderId;
  const activeActions = screen === 'Orders' && view === 'active' ? data?.orders.filter(orderStep) ?? [] : [];
  const inProgress = screen === 'Orders' && view === 'active' ? data?.orders.filter((order) => !orderStep(order)) ?? [] : [];

  return <>
    <View style={design.workspace}>
      <View style={design.workspaceName}>
        <Icon name="storefront-outline" />
        <Text style={styles.label}>Your store</Text>
      </View>
      {workspaceSwitcher}
    </View>
    <View accessibilityRole="tablist" style={design.tabs}>{tabs.map(([name, icon]) => <Pressable key={name} accessibilityRole="tab"
      accessibilityState={{ selected: screen === name || (name === 'Products' && screen === 'Store location'), disabled: working }}
      disabled={working} onPress={() => navigate(name)}
      style={[design.tab, (screen === name || (name === 'Products' && screen === 'Store location')) && design.selected]}>
      <Ionicons name={icon} size={18} color={screen === name ? '#9a3e0c' : '#625970'} />
      <Text style={design.tabLabel}>{name}</Text>
    </Pressable>)}</View>
    {screen === 'Store location' ? <Pressable accessibilityRole="button" onPress={() => navigate('Products')} style={design.inlineAction}>
      <Text style={styles.link}>‹ Products</Text>
    </Pressable> : null}
    {screen === 'Referrals' ? <Pressable accessibilityRole="button" onPress={() => navigate('Overview')} style={design.inlineAction}>
      <Text style={styles.link}>‹ Overview</Text>
    </Pressable> : null}
    {!showingOrder ? <Text accessibilityRole="header" style={styles.heading}>{screen === 'Referrals' ? 'Affiliate' : screen}</Text> : null}
    {!showingOrder && (screen === 'Overview' || screen === 'Orders') && query.error ? <Text style={styles.error} accessibilityRole="alert">{query.error}</Text> : null}
    {!showingOrder && (screen === 'Overview' || screen === 'Orders') && !data && !query.error ? <Text style={styles.body}>Loading {screen.toLowerCase()}…</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={design.notice}>{notice}</Text> : null}
    {actionError ? <Text accessibilityRole="alert" style={styles.error}>{actionError}</Text> : null}
    {showingOrder ? <MerchantOrderDetail key={showingOrder} id={showingOrder} userId={userId}
      working={working} run={runOrder} chat={() => navigate('Messages', showingOrder)} close={goBack} /> : null}
    {screen === 'Overview' && data && !showingOrder ? <>
      <View style={design.overviewCard}>
        <Text accessibilityRole="header" style={design.overviewTitle}>Needs attention</Text>
        <Text style={design.balanceLabel}>{data.count || data.pickupCount ? 'Start with confirmations and rider handoffs.' : 'No orders waiting for confirmation or pickup.'}</Text>
        <View style={design.overviewMetrics}>
          <Pressable accessibilityRole="button" accessibilityLabel={data.count + ' orders awaiting confirmation'}
            onPress={() => { selectOrderView('active'); navigate('Orders', data.count === 1 ? data.next : null); }} style={design.overviewMetric}>
            <Text style={design.overviewNumber}>{data.count}</Text><Text style={design.balanceLabel}>Confirmations ›</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={(data.pickupCount ?? 0) + ' rider pickups'}
            onPress={() => {
              if (data.pickupCount === 1 && data.orders[0]) openOrder(data.orders[0].id);
              else { selectOrderView('active'); navigate('Orders'); }
            }} style={design.overviewMetric}>
            <Text style={design.overviewNumber}>{data.pickupCount ?? 0}</Text><Text style={design.balanceLabel}>Rider pickups ›</Text>
          </Pressable>
        </View>
      </View>
      {data.orders.length ? <>
        <Text accessibilityRole="header" style={styles.label}>Riders waiting for pickup</Text>
        {orderList(data.orders)}
      </> : null}
      {data.inventoryUnavailable ? <Text style={styles.error} accessibilityRole="alert">Some inventory updates couldn’t load. Refresh to try again.</Text> : null}
      {data.stockAlerts?.length ? <View style={[styles.card, design.stockAlert]} accessibilityLiveRegion="polite">
        <Text accessibilityRole="header" style={styles.label}>New inventory alerts</Text>
        {data.stockAlerts.map((alert) => <View key={alert.id} style={{ gap: 5 }}>
          <Text style={styles.body}>{alert.message}</Text>
          <Button title="Review product stock" secondary action={() => {
            const product = alert.metadata?.product_id;
            navigate('Products', typeof product === 'string' ? product : 'sold-out');
            void backend().from('notifications').update({ read: true }).eq('id', alert.id).eq('user_id', userId).then(() => {});
          }} />
        </View>)}
      </View> : null}
      {data.soldOutCount ? <View accessibilityLiveRegion="polite" style={[styles.card, design.stockAlert]}>
        <Text accessibilityRole="header" style={styles.label}>{data.soldOutCount} {data.soldOutCount === 1 ? 'product' : 'products'} out of stock</Text>
        {data.soldOut?.map((product) => <Pressable key={product.id} accessibilityRole="button"
          style={design.overviewLink} onPress={() => navigate('Products', product.id)}>
          <Text style={[styles.body, design.fill]}>{product.name}</Text><Text style={styles.link}>Update stock ›</Text>
        </Pressable>)}
        <Pressable accessibilityRole="button" style={design.inlineAction} onPress={() => navigate('Products', 'sold-out')}>
          <Text style={styles.link}>All out-of-stock products ›</Text>
        </Pressable>
      </View> : null}
      <Text accessibilityRole="header" style={styles.label}>Store shortcuts</Text>
      <Next title={data.unread ? data.unread + ' new order messages' : 'Messages'} detail="Open your order conversations."
        icon="chatbubbles-outline" onPress={() => navigate('Messages')} />
      <Next title="Manage products" detail="Update stock, prices, or listings." icon="basket-outline" onPress={() => navigate('Products')} />
      <Pressable accessibilityRole="button" style={design.inlineAction} onPress={() => navigate('Referrals')}>
        <Text style={styles.link}>Affiliate link ›</Text>
      </Pressable>
    </> : null}
    {screen === 'Orders' && !showingOrder ? <>
      <View accessibilityRole="tablist" style={design.tabs}>{(['active', 'past'] as const).map((mode) => <Pressable key={mode}
        accessibilityRole="tab" accessibilityState={{ selected: view === mode }} onPress={() => selectOrderView(mode)}
        style={[design.tab, view === mode && design.selected]}><Text style={styles.link}>{mode === 'active' ? 'Active orders' : 'Past orders'}</Text></Pressable>)}</View>
      {data ? <>
      {view === 'active' && data.orders.length ? <>
        {activeActions.length ? <>
          <Text accessibilityRole="header" style={styles.label}>Needs action</Text>
          {orderList(activeActions)}
        </> : null}
        {inProgress.length ? <>
          <Text accessibilityRole="header" style={styles.label}>In progress</Text>
          {orderList(inProgress)}
        </> : null}
      </> : orderList(data.orders)}
      {!data.orders.length ? <View style={styles.card}>
        <Text style={styles.label}>{view === 'active' ? 'No active orders' : 'No past orders yet'}</Text>
        <Text style={styles.body}>{view === 'active' ? 'Orders that need confirmation, preparation or pickup will appear here.'
          : 'Completed and closed orders will appear here.'}</Text>
        {view === 'active' ? <Button title="View past orders" secondary action={() => selectOrderView('past')} /> : null}
      </View> : null}
      <View style={styles.row}>
        {page ? <Button title="Previous page" secondary action={() => { setPage(page - 1); setOrderId(null); scrollToTop(); }} /> : null}
        {(page + 1) * 12 < data.count ? <Button title="Next page" secondary action={() => { setPage(page + 1); setOrderId(null); scrollToTop(); }} /> : null}
      </View>
      </> : null}
    </> : null}
    {!showingOrder && (screen === 'Overview' || screen === 'Orders') ? <Pressable accessibilityRole="button" disabled={query.loading}
      style={design.inlineAction} onPress={query.retry}><Text style={styles.link}>{query.loading ? 'Refreshing…' : 'Refresh ' + screen.toLowerCase()}</Text></Pressable> : null}
    {screen === 'Products' ? <MerchantProducts key={productId ?? 'catalog'} userId={userId} initialProduct={productId} openLocation={() => navigate('Store location')} scrollToTop={scrollToTop} /> : null}
    {screen === 'Messages' ? <MerchantMessages userId={userId} initialOrder={chatId} /> : null}
    {screen === 'Transactions' ? <DeviceAccessGate label="Merchant transactions"><MerchantTransactions userId={userId} openOrder={(id, status) => {
      setView(past.includes(status ?? '') ? 'past' : 'active'); navigate('Orders', id);
    }} /></DeviceAccessGate> : null}
    {screen === 'Store location' ? <MerchantLocation userId={userId} /> : null}
    {screen === 'Referrals' ? <MerchantReferrals /> : null}
  </>;
}

function Icon({ name }: { name: keyof typeof Ionicons.glyphMap }) {
  return <View style={design.icon}><Ionicons name={name} color="#9a3e0c" size={20} /></View>;
}

function Next({ title, detail, icon, onPress }: { title: string; detail: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }) {
  return <Pressable accessibilityRole="button" style={design.row} onPress={onPress}>
    <Icon name={icon} /><View style={design.fill}><Text style={styles.label}>{title}</Text><Text style={styles.body}>{detail}</Text></View>
    <Ionicons name="chevron-forward" color="#775544" size={18} />
  </Pressable>;
}

function MerchantOrderDetail({ id, userId, working, run, chat, close }: {
  id: string; userId: string; working: boolean; run: (id: string, action: 'verify_pickup' | 'request_rider_for_order' | 'confirm_merchant_order', code?: string) => Promise<void>;
  chat: () => void; close: () => void;
}) {
  const [code, setCode] = useState('');
  const load = useCallback(async () => merchantResult(await backend().from('orders').select(
    'id,status,payment_status,created_at,rider_id,total_amount,delivery_address_snapshot,order_items(id,quantity,price_per_unit,products(name)),customer:customer_id(full_name,phone),agent:assigned_agent_id(full_name,phone),rider:rider_id(full_name,phone)',
  ).eq('merchant_id', userId).eq('id', id).maybeSingle()), [userId, id]);
  const { data, error, loading, retry } = usePublicData(load, null);
  type Person = { full_name: string | null; phone: string | null };
  const step = data && orderStep(data);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Close order details" style={design.inlineAction} disabled={working} onPress={close}>
      <Text style={styles.link}>‹ Back to list</Text>
    </Pressable>
    <Text accessibilityRole="header" style={styles.heading}>Order {number(id)}</Text>
    {loading ? <Text style={styles.body}>Loading order details…</Text> : null}
    {error ? <><Text style={styles.error}>{error}</Text><Button title="Retry order" secondary action={retry} /></> : null}
    {!data && !loading && !error ? <Text style={styles.body}>This order is unavailable.</Text> : null}
    {data ? <>
      <View style={styles.card}>
        <View style={design.orderSummary}>
          <Text style={design.statusTag}>{orderStatus(data.status)}</Text>
          <Text style={[design.statusTag, data.payment_status === 'paid' && design.paidTag]}>{paymentStatus(data.payment_status)}</Text>
          <Text style={design.orderAmount}>{money(data.total_amount)}</Text>
        </View>
        <Text style={design.small}>Placed {date(data.created_at)}</Text>
        {data.delivery_address_snapshot?.address_label ? <Text style={styles.body}>{data.delivery_address_snapshot.address_label}</Text> : null}
      </View>
      {step ? <View style={[styles.card, design.actionCard]}>
        <Text accessibilityRole="header" style={styles.label}>{step.title}</Text>
        <Text style={styles.body}>{step.detail}</Text>
        {data.status === confirmation ? <Button title="Confirm order" disabled={working} action={() =>
          Alert.alert('Confirm this order?', 'Confirm only if you can prepare the listed items.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: () => void run(id, 'confirm_merchant_order') },
          ])} /> : !data.rider_id ? <Button title="Request rider" disabled={working}
          action={() => void run(id, 'request_rider_for_order')} /> : <>
          <Field accessibilityLabel="Rider pickup code" placeholder="Enter rider pickup code" keyboardType="number-pad" value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, ''))} maxLength={12} editable={!working} />
          <Button title="Verify rider pickup" disabled={working || !code.trim()} action={() => void run(id, 'verify_pickup', code.trim())} />
        </>}
      </View> : null}
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.label}>{data.status === confirmation || data.status === 'processing' ? 'Items to prepare' : 'Order items'}</Text>
        {data.order_items.map((item) => <View key={item.id} style={design.overviewLink}>
          <Text style={[styles.body, design.fill]}>{merchantRelation(item.products as unknown as Person & { name: string })?.name || 'Item'}</Text>
          <Text style={styles.body}>× {item.quantity}</Text>
          <Text style={design.small}>{money(item.price_per_unit)} each</Text>
        </View>)}
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.label}>Order contacts</Text>
        {(['customer', 'agent', 'rider'] as const).map((role) => {
          const person = merchantRelation(data[role] as unknown as Person | Person[] | null);
          const phone = person?.phone?.replace(/[^+\d]/g, '');
          return person ? <View key={role} style={design.overviewLink}>
            <View style={design.fill}><Text style={styles.body}>{person.full_name || role}</Text><Text style={design.small}>{role}</Text></View>
            {phone && /^\+?\d{7,15}$/.test(phone) ? <Pressable accessibilityRole="button" accessibilityLabel={'Call ' + role}
              style={design.inlineAction} onPress={() => { void Linking.openURL('tel:' + phone).catch(() => Alert.alert('Could not open the dialer', phone)); }}>
              <Text style={styles.link}>Call</Text>
            </Pressable> : null}
          </View> : null;
        })}
        <Button title="Open order messages" secondary disabled={working} action={chat} />
      </View>
    </> : null}
  </>;
}

function MerchantTransactions({ userId, openOrder }: { userId: string; openOrder: (id: string, status: string | null) => void }) {
  const [filter, setFilter] = useState<'All' | 'Pending' | 'Wallet'>('All');
  const [visible, setVisible] = useState(8);
  const [showSales, setShowSales] = useState(false);
  const load = useCallback(async () => {
    const db = backend();
    const walletResult = db.from('wallets').select('id,balance').eq('owner_id', userId).eq('type', 'merchant').maybeSingle();
    const query = () => db.from('orders').select('id,status,payment_status,created_at,order_financials(merchant_base_total_kobo,settlement_status),order_items(quantity,price_per_unit,total_price,products(id,name))')
      .eq('merchant_id', userId).order('created_at', { ascending: false }).order('id');
    const [walletResponse, firstOrders] = await Promise.all([walletResult, query().range(0, 199)]);
    const wallet = walletResponse.data;
    const orders = firstOrders.data ?? [];
    let ordersIncomplete = Boolean(firstOrders.error);
    if (orders.length === 200) {
      for (let start = 200; ; start += 200) {
        const response = await query().range(start, start + 199);
        if (response.error) { ordersIncomplete = true; break; }
        const batch = response.data ?? [];
        orders.push(...batch);
        if (batch.length < 200) break;
      }
    }
    const ledgerResponse = wallet ? await db.from('ledger_entries').select('id,amount,description,reference_id,created_at')
      .eq('wallet_id', wallet.id).order('created_at', { ascending: false }).order('id').limit(40) : null;
    return { wallet, orders, ledger: ledgerResponse?.data ?? [], ordersIncomplete,
      walletUnavailable: Boolean(walletResponse.error), ledgerUnavailable: Boolean(walletResponse.error || ledgerResponse?.error) };
  }, [userId]);
  const { data, loading, error, retry } = usePublicData(load, null);
  const sales = new Map<string, { name: string; units: number; amount: number }>();
  const monthly = new Map<string, number>();
  let pending = 0;
  let settled = 0;
  const settlements = (data?.orders ?? []).filter((order) => order.payment_status === 'paid' && order.status !== 'cancelled');
  for (const order of settlements) {
    const financial = merchantRelation(order.order_financials);
    if (financial?.settlement_status === 'pending') pending += financial.merchant_base_total_kobo ?? 0;
    if (financial?.settlement_status === 'completed') settled += financial.merchant_base_total_kobo ?? 0;
    for (const item of order.order_items) {
      const product = merchantRelation(item.products as unknown as { id: string; name: string } | { id: string; name: string }[] | null);
      const key = product?.id ?? 'unavailable';
      const previous = sales.get(key) ?? { name: product?.name || 'Unavailable product', units: 0, amount: 0 };
      const amount = item.total_price ?? item.price_per_unit * item.quantity;
      sales.set(key, { ...previous, units: previous.units + item.quantity, amount: previous.amount + amount });
      const month = order.created_at.slice(0, 7);
      monthly.set(month, (monthly.get(month) ?? 0) + amount);
    }
  }
  const months = [...monthly.entries()].sort(([first], [second]) => first.localeCompare(second));
  const displayedMonths = months.slice(-12);
  const maxMonth = Math.max(1, ...displayedMonths.map(([, amount]) => amount));
  const pendingOrders = settlements.filter((order) => merchantRelation(order.order_financials)?.settlement_status === 'pending');
  const activity = [
    ...(filter !== 'Wallet' ? pendingOrders.map((order) => ({
      id: 'order-' + order.id, title: 'Order ' + number(order.id), when: order.created_at,
      amount: merchantRelation(order.order_financials)?.merchant_base_total_kobo ?? 0,
      state: 'Awaiting settlement', open: () => openOrder(order.id, order.status), pending: true,
    })) : []),
    ...(filter !== 'Pending' ? (data?.ledger ?? []).map((entry) => ({
      id: 'wallet-' + entry.id, title: entry.description || 'Wallet entry', when: entry.created_at,
      amount: entry.amount, state: entry.amount < 0 ? 'Wallet debit' : 'Wallet credit',
      open: undefined, pending: false,
    })) : []),
  ].sort((a, b) => b.when.localeCompare(a.when));
  const totals = [...sales.values()].reduce((sum, item) => ({ amount: sum.amount + item.amount, units: sum.units + item.units }), { amount: 0, units: 0 });
  return <>
    {loading && !data ? <Text style={styles.body}>Loading transactions…</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {data ? <>
      <View style={design.balanceHero}>
        <View style={design.workspace}>
          <Text style={design.balanceLabel}>Available balance</Text>
          <Ionicons name="wallet-outline" size={23} color="#ffca9f" />
        </View>
        <Text style={design.balanceValue}>{data.walletUnavailable ? 'Unavailable' : money(data.wallet?.balance ?? 0)}</Text>
        <Text style={design.balanceLabel}>In your merchant wallet</Text>
      </View>
      <View style={design.balancePair}>
        <View style={[styles.card, design.fill]}><Text style={styles.body}>Pending settlement</Text>
          <Text style={design.metricValue}>{data.ordersIncomplete ? 'Unavailable' : money(pending)}</Text>
          <Text style={design.small}>{data.ordersIncomplete ? 'Orders couldn’t fully load' : `${pendingOrders.length} awaiting credit`}</Text></View>
        <View style={[styles.card, design.fill]}><Text style={styles.body}>Settled earnings</Text>
          <Text style={design.metricValue}>{data.ordersIncomplete ? 'Unavailable' : money(settled)}</Text>
          <Text style={design.small}>Already credited</Text></View>
      </View>
      <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showSales }} onPress={() => setShowSales(!showSales)} style={design.workspace}>
          <Text style={styles.label}>Sales and product statistics</Text>
          <Ionicons name={showSales ? 'chevron-up' : 'chevron-down'} size={18} color="#853d0e" />
        </Pressable>
        {showSales ? data.ordersIncomplete ? <Text style={styles.error}>Sales statistics couldn’t fully load.</Text> : <>
          <Text style={design.metricValue}>{money(totals.amount)} gross sales</Text>
          <Text style={styles.body}>{settlements.length} paid orders · {totals.units} units sold</Text>
          {displayedMonths.length ? <Text style={styles.label}>Monthly sales</Text> : null}
          {displayedMonths.map(([month, amount]) => <View key={month} style={{ gap: 4 }}>
            <Text style={styles.body}>{new Date(month + '-01T12:00:00Z').toLocaleDateString('en-NG', { month: 'short', year: 'numeric' })} · {money(amount)}</Text>
            <View style={design.barTrack}><View style={[design.bar, { width: `${Math.max(0, amount / maxMonth) * 100}%` }]} /></View>
          </View>)}
          <Text style={styles.label}>Products by units sold</Text>
          {[...sales.entries()].sort((a, b) => b[1].units - a[1].units).map(([id, item]) =>
            <Text key={id} style={styles.body}>{item.name} · {item.units} sold · {money(item.amount)}</Text>)}
          {!sales.size ? <Text style={styles.body}>No recorded sales.</Text> : null}
          {settlements.length ? <Text style={styles.label}>Recent paid orders</Text> : null}
          {settlements.slice(0, 10).map((order) => <Next key={order.id} title={number(order.id)}
            detail={date(order.created_at) + ' · ' + formatStatus(merchantRelation(order.order_financials)?.settlement_status)}
            icon="receipt-outline" onPress={() => openOrder(order.id, order.status)} />)}
        </> : null}
      </View>
      <View style={design.workspace}>
        <Text accessibilityRole="header" style={styles.label}>Recent activity</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh transactions" disabled={loading} onPress={retry} style={design.inlineAction}>
          <Ionicons name="refresh" size={21} color="#853d0e" />
        </Pressable>
      </View>
      <View style={design.tabs}>{(['All', 'Pending', 'Wallet'] as const).map((item) => <Pressable key={item} accessibilityRole="tab"
        accessibilityState={{ selected: filter === item }} onPress={() => { setFilter(item); setVisible(8); }}
        style={[design.tab, filter === item && design.selected]}><Text style={styles.link}>{item}</Text></Pressable>)}</View>
      {((filter !== 'Pending' && data.ledgerUnavailable) || (filter !== 'Wallet' && data.ordersIncomplete)) ?
        <Text style={styles.error} accessibilityRole="alert">Some activity couldn’t load. Refresh to try again.</Text> : null}
      {activity.length ? activity.slice(0, visible).map((item) => {
        const content = <>
          <Icon name={item.pending ? 'time-outline' : item.amount < 0 ? 'arrow-up-outline' : 'arrow-down-outline'} />
          <View style={design.fill}><Text style={styles.label}>{item.title}</Text>
            <Text style={design.small}>{item.state} · {date(item.when)}</Text></View>
          <Text style={item.pending ? styles.link : design.metricValue}>{item.amount > 0 && !item.pending ? '+' : ''}{money(item.amount)}</Text>
          {item.open ? <Ionicons name="chevron-forward" size={15} color="#775544" /> : null}
        </>;
        return item.open ? <Pressable key={item.id} accessibilityRole="button" style={design.row} onPress={item.open}>{content}</Pressable>
          : <View key={item.id} style={design.row}>{content}</View>;
      }) : <View style={styles.card}><Text style={styles.body}>{filter === 'Pending' ? 'No pending settlements to show.'
        : filter === 'Wallet' ? 'No wallet activity to show.' : 'Payments and settlements will appear here.'}</Text></View>}
      {activity.length > visible ? <Button title="Show more activity" secondary action={() => setVisible(visible + 8)} /> : null}
    </> : null}
    {!data && error ? <Button title="Retry transactions" secondary disabled={loading} action={retry} /> : null}
  </>;
}

const design = StyleSheet.create({
  workspace: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  workspaceName: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  inlineAction: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  balanceHero: { backgroundColor: '#282045', borderRadius: 18, padding: 18, gap: 7 },
  balanceLabel: { color: '#f1e8f5', fontSize: 14, fontWeight: '600' },
  balanceValue: { color: '#fff', fontSize: 30, fontWeight: '800', fontVariant: ['tabular-nums'] },
  balancePair: { flexDirection: 'row', gap: 9 },
  metricValue: { color: '#282045', fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  small: { color: '#645a70', fontSize: 12 },
  overviewCard: { backgroundColor: '#282045', borderRadius: 19, padding: 16, gap: 9 },
  overviewTitle: { color: 'white', fontSize: 21, fontWeight: '800' },
  overviewMetrics: { flexDirection: 'row', gap: 9, marginTop: 6 },
  overviewMetric: { minWidth: 0, flexGrow: 1, flexBasis: 0, borderRadius: 13, backgroundColor: '#40365e', padding: 11, gap: 3 },
  overviewNumber: { color: '#ffcb9d', fontSize: 25, fontWeight: '800', fontVariant: ['tabular-nums'] },
  overviewLink: { flexDirection: 'row', alignItems: 'center', minHeight: 42, gap: 8, borderTopWidth: 1, borderTopColor: '#eee0d8', paddingVertical: 6 },
  orderCard: { backgroundColor: '#fff', padding: 13, gap: 10, borderRadius: 15, borderWidth: 1, borderColor: '#e9dcd0' },
  orderSummary: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  statusTag: { fontSize: 12, fontWeight: '700', color: '#483858', backgroundColor: '#f1eaf6', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5, overflow: 'hidden' },
  paidTag: { color: '#215d40', backgroundColor: '#e7f3eb' },
  orderAmount: { color: '#282045', fontSize: 15, fontWeight: '800', marginLeft: 'auto', fontVariant: ['tabular-nums'] },
  actionCard: { backgroundColor: '#fff6eb', borderColor: '#efcda9' },
  tabs: { flexDirection: 'row', backgroundColor: '#f5f0f8', borderRadius: 14, padding: 3 },
  tab: { flex: 1, minHeight: 51, justifyContent: 'center', alignItems: 'center', gap: 4, borderRadius: 10 },
  tabLabel: { fontSize: 10, fontWeight: '700', textAlign: 'center', color: '#423750' },
  selected: { backgroundColor: '#ffe9d6', borderColor: '#eba469' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', borderColor: '#e9dcd0', borderWidth: 1, borderRadius: 14, padding: 12 },
  icon: { backgroundColor: '#fff0e0', borderRadius: 11, padding: 8 },
  fill: { flex: 1 },
  notice: { backgroundColor: '#def4e6', color: '#145135', padding: 10, borderRadius: 10 },
  stockAlert: { backgroundColor: '#fff0e9', borderColor: '#e48c72' },
  barTrack: { height: 5, backgroundColor: '#f2e7f6', borderRadius: 5, overflow: 'hidden' },
  bar: { height: 5, backgroundColor: '#e97a25', borderRadius: 5 },
});
