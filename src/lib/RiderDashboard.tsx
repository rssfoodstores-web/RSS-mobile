import { Pressable, Text, View } from './themedNative';
import { useWorkspaceBack, useWorkspaceSections } from './workspaceNavigation';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { Component, useCallback, useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet } from 'react-native';
import { WorkspaceMessages } from './AgentDashboard';
import { backend, message, money } from './backend';
import { MerchantReferrals } from './MerchantStore';
import { DeviceAccessGate } from './DeviceAccessGate';
import { usePublicData } from './publicPages';
import { handoffStatuses, loadRiderDeliveries, loadRiderEarnings, loadRiderOffers, markRiderAlertRead, recordRiderLocation, riderAction } from './riderData';
import type { RiderDelivery, RiderOffer, RiderPoint } from './riderData';
import { riderDirections } from './riderDirections';
import { Button, Field, styles } from './ui';

const tabs = [['Deliveries', 'bicycle-outline'], ['Overview', 'grid-outline'], ['Messages', 'chatbubbles-outline'], ['Referrals', 'people-outline']] as const;
type Screen = typeof tabs[number][0];
const issueActions = [['failed', 'Failed delivery'], ['reschedule', 'Reschedule'], ['return_to_merchant', 'Return to merchant']] as const;
const short = (id: string) => '#' + id.slice(0, 8).toUpperCase();
const status = (value: string | null) => value?.replaceAll('_', ' ') || 'Unknown';
const payout = (value: number | null) => value == null ? 'Unavailable' : money(value);

export function RiderDashboard({ userId, scrollToTop, openProfile, workspaceSwitcher }: {
  userId: string; scrollToTop: () => void; openProfile: () => void; workspaceSwitcher: ReactNode;
}) {
  const sections = useWorkspaceSections<Screen>('Deliveries');
  const screen = sections.section;
  const [selection, setSelection] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [position, setPosition] = useState<RiderPoint | null>(null);
  const [locationError, setLocationError] = useState('');
  const [offersError, setOffersError] = useState('');
  const [offers, setOffers] = useState<RiderOffer[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [loadingOffers, setLoadingOffers] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const actionLock = useRef(false);
  const latest = useRef<RiderPoint | null>(null);
  const lastUpdate = useRef(0);
  const retryLocation = useRef<(() => void) | null>(null);
  const refreshOffers = useRef<(() => void) | null>(null);

  const load = useCallback(() => loadRiderDeliveries(userId), [userId]);
  const deliveries = usePublicData(load, null);
  const refresh = useRef(deliveries.retry);
  useEffect(() => { refresh.current = deliveries.retry; }, [deliveries.retry]);
  const current = deliveries.data?.deliveries ?? [];
  const handoff = current.find((item) => handoffStatuses.includes(item.status ?? ''));
  const selected = current.find((item) => item.id === selection) ?? handoff ?? current[0];
  const canBrowse = online && foreground && !handoff && !!deliveries.data && !deliveries.error;

  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state !== 'active') setPosition(null);
      if (state === 'active') refresh.current();
    });
    return () => listener.remove();
  }, []);

  useFocusEffect(useCallback(() => {
    const db = backend();
    const subscription = db.channel('rider-mobile-' + userId).on('postgres_changes', {
      event: '*', schema: 'public', table: 'orders', filter: 'rider_id=eq.' + userId,
    }, () => refresh.current()).on('postgres_changes', {
      event: '*', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + userId,
    }, () => refresh.current()).subscribe();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') refresh.current();
    }, 30000);
    return () => { clearInterval(interval); void db.removeChannel(subscription); };
  }, [userId]));

  useFocusEffect(useCallback(() => {
    if (!online || !foreground) return;
    let active = true;
    let attempt = 0;
    let watcher: Location.LocationSubscription | undefined;
    async function start() {
      const request = ++attempt;
      watcher?.remove();
      latest.current = null;
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) throw new Error('Allow location access to find nearby delivery requests.');
        if (!active || request !== attempt) return;
        const subscription = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 10 }, ({ coords }) => {
          if (!active || request !== attempt) return;
          const point = { lat: coords.latitude, lng: coords.longitude };
          if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return;
          const first = latest.current === null;
          latest.current = point;
          setPosition(point);
          setLocationError('');
          if (first) refreshOffers.current?.();
          if (Date.now() - lastUpdate.current >= 30000) {
            lastUpdate.current = Date.now();
            void recordRiderLocation(userId, point).catch(() => {
              if (active && request === attempt) { lastUpdate.current = 0; setLocationError('Your location could not be shared. Try again.'); }
            });
          }
        }, () => {
          if (active && request === attempt) {
            latest.current = null;
            setPosition(null);
            setLocationError('Location is unavailable. Check your phone settings.');
          }
        });
        if (!active || request !== attempt) subscription.remove();
        else watcher = subscription;
      } catch (error) {
        if (active && request === attempt) {
          setOnline(false);
          setPosition(null);
          setOffers([]);
          setLocationError(message(error));
        }
      } finally {
        if (active && request === attempt) setAvailabilityBusy(false);
      }
    }
    retryLocation.current = () => { void start(); };
    void start();
    return () => { active = false; watcher?.remove(); latest.current = null; retryLocation.current = null; };
  }, [foreground, online, userId]));

  const hasPosition = !!position;
  useFocusEffect(useCallback(() => {
    if (!canBrowse || !hasPosition) return;
    let active = true;
    let request = 0;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    async function update() {
      if (!latest.current) return;
      const started = ++request;
      try {
        const rows = await loadRiderOffers(latest.current);
        if (active && started === request) { setOffers(rows); setOffersError(''); }
      } catch (error) {
        if (active && started === request) { setOffers([]); setOffersError(message(error)); }
      } finally {
        if (active && started === request) setLoadingOffers(false);
      }
    }
    function schedule() {
      clearTimeout(scheduled);
      scheduled = setTimeout(() => { void update(); }, 250);
    }
    const db = backend();
    const subscription = db.channel('rider-offers-mobile-' + userId).on('postgres_changes', {
      event: '*', schema: 'public', table: 'orders', filter: 'status=eq.ready_for_pickup',
    }, schedule).subscribe();
    const interval = setInterval(() => { void update(); }, 30000);
    refreshOffers.current = schedule;
    void update();
    return () => { active = false; refreshOffers.current = null; clearInterval(interval); clearTimeout(scheduled); void db.removeChannel(subscription); };
  }, [canBrowse, hasPosition, userId]));

  function navigate(next: Screen, orderId: string | null = null, back = false) {
    setChatId(next === 'Messages' ? orderId : null);
    if (back) sections.back();
    else sections.open(next);
    scrollToTop();
  }

  function goBack() {
    if (sections.previous) navigate(sections.previous, null, true);
  }
  useWorkspaceBack(goBack);

  function toggleAvailability() {
    if (availabilityBusy && !online) return;
    setLocationError('');
    setOffersError('');
    setOffers([]);
    setPosition(null);
    if (online) {
      setAvailabilityBusy(true);
      setOnline(false);
      setLoadingOffers(false);
      setAvailabilityBusy(false);
      return;
    }
    setAvailabilityBusy(true);
    setLoadingOffers(true);
    setOnline(true);
  }

  async function run(action: () => Promise<string | undefined>, success: string, onSuccess?: () => void) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true); setActionError(''); setNotice('');
    try {
      const result = await action();
      setNotice(result || success);
      onSuccess?.();
      refresh.current();
      refreshOffers.current?.();
    } catch (error) {
      setActionError(message(error));
      refresh.current();
      refreshOffers.current?.();
    } finally { actionLock.current = false; setBusy(false); }
  }

  return <>
    {sections.previous ? <Button title={'Back to ' + sections.previous} secondary action={goBack} /> : null}
    <View style={rider.hero}>
      <View style={rider.workspaceHeader}>
        <View style={rider.workspaceName}><Ionicons name="bicycle-outline" size={18} color="#ffbc86" /><Text style={rider.eyebrow}>RIDER WORKSPACE</Text></View>
        {workspaceSwitcher}
      </View>
      <Text style={rider.title}>{screen === 'Deliveries' ? 'Delivery queue' : screen}</Text>
      <Text style={rider.subtitle}>{screen === 'Deliveries' ? 'Find nearby requests and manage each handoff.'
        : screen === 'Overview' ? 'Track completed deliveries and earnings.' : screen === 'Messages' ? 'Stay in touch with your order team.' : 'Share your affiliate link.'}</Text>
    </View>
    <View accessibilityRole="tablist" style={rider.tabs}>{tabs.map(([name, icon]) => <Pressable
      accessibilityRole="tab" accessibilityState={{ selected: screen === name }} key={name} disabled={busy}
      onPress={() => navigate(name)} style={[rider.tab, screen === name && rider.selected]}>
      <Ionicons name={icon} size={19} color={screen === name ? '#9a3e0c' : '#57516a'} />
      <Text style={rider.tabText}>{name}</Text>
    </Pressable>)}</View>
    {screen === 'Deliveries' ? <>
      <View style={styles.card}>
        <View style={rider.between}><Text style={styles.label}>Delivery availability</Text>
          <Text style={[rider.pill, online && position && rider.online]}>{availabilityBusy ? 'Starting…' : !online ? 'Offline' : locationError ? 'Check location' : position ? 'Online' : 'Locating'}</Text>
        </View>
        <Text style={styles.body}>{online ? 'Your location updates while the Rider workspace is open.' : 'Go online to share your location and find nearby deliveries.'}</Text>
        <View style={styles.row}>
          <Button title={availabilityBusy ? 'Updating…' : online ? 'Go offline' : 'Go online'} secondary={online}
            disabled={availabilityBusy && !online} action={toggleAvailability} />
          <Button title="Refresh deliveries" disabled={deliveries.loading} secondary action={() => {
            deliveries.retry(); refreshOffers.current?.();
          }} />
        </View>
        {locationError ? <><Text style={styles.error}>{locationError}</Text>
          <Button title="Retry location" secondary action={() => {
            setLocationError(''); setPosition(null); setOffers([]); setLoadingOffers(true); retryLocation.current?.();
          }} /></> : null}
      </View>
      {notice ? <Text style={rider.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}
      {actionError || deliveries.error ? <Text style={styles.error} accessibilityRole="alert">{actionError || deliveries.error}</Text> : null}
      {deliveries.data?.alerts.length ? <View style={styles.card} accessibilityLiveRegion="polite">
        <Button title={(alertsOpen ? 'Hide delivery alerts' : 'Delivery alerts') + ` · ${deliveries.data.alerts.length}`}
          secondary action={() => setAlertsOpen(!alertsOpen)} />
        {alertsOpen ? deliveries.data.alerts.map((item) => <View key={item.id} style={rider.queueItem}>
          <Text style={styles.label}>{item.title}</Text>
          <Text style={styles.body}>{item.message}</Text>
          <Button title="Mark alert as read" secondary disabled={busy}
            action={() => void run(async () => { await markRiderAlertRead(userId, item.id); return undefined; }, 'Alert marked as read.')} />
        </View>) : null}
      </View> : null}
      {deliveries.data?.alertsUnavailable ? <Text style={styles.body}>Delivery alerts could not be refreshed.</Text> : null}
      {selected ? <ActiveDelivery key={selected.id + selected.status} order={selected} position={online && foreground ? position : null}
        busy={busy} refresh={deliveries.retry} run={run} openChat={() => navigate('Messages', selected.id)} /> : null}
      {current.length > 1 ? <View style={styles.card}>
        <Text style={styles.label}>Assigned deliveries</Text>
        {current.map((item) => <Button key={item.id} secondary title={`${short(item.id)} · ${status(item.status)}`}
          disabled={busy || selected?.id === item.id} action={() => { setSelection(item.id); scrollToTop(); }} />)}
      </View> : null}
      {handoff ? <Text style={styles.body}>Finish your current handoff before accepting another delivery.</Text> : null}
      {canBrowse ? <View style={styles.card}>
        <Text style={styles.label}>Nearby delivery requests</Text>
        {!position && !locationError ? <Text style={styles.body}>Finding your location…</Text> : null}
        {loadingOffers && position && !offersError ? <Text style={styles.body}>Loading delivery requests…</Text> : null}
        {offersError ? <Text style={styles.error}>{offersError}</Text> : null}
        {!loadingOffers && position && !offersError && !offers.some((offer) => !dismissed.includes(offer.id))
          ? <Text style={styles.body}>No nearby delivery requests right now.</Text> : null}
        {offers.filter((offer) => !dismissed.includes(offer.id)).map((offer) => <View key={offer.id} style={rider.queueItem}>
          <Text style={styles.label}>{offer.merchant_name || 'Merchant'} · {short(offer.id)}</Text>
          <DeliverySteps step={0} />
          {offer.merchant_address ? <Text style={styles.body}>{offer.merchant_address}</Text> : null}
          <Text style={styles.body}>Delivery payout {payout(offer.rider_payout_kobo)}</Text>
          <View style={styles.row}>
            <Button title="Accept delivery" disabled={busy} action={() => void run(() => riderAction('claim_ready_order', offer.id),
              'Delivery assigned to you.', () => { setSelection(offer.id); scrollToTop(); })} />
            <Button title="Dismiss offer" secondary disabled={busy} action={() => setDismissed((items) => [...items, offer.id])} />
          </View>
        </View>)}
      </View> : null}
      <View style={styles.card}>
        <Text style={styles.label}>Recent completed deliveries</Text>
        {deliveries.data?.historyError ? <Text style={styles.error}>Delivery history could not be loaded.</Text> : null}
        {deliveries.loading && !deliveries.data ? <Text style={styles.body}>Loading deliveries…</Text> : null}
        {deliveries.data && !deliveries.data.history.length ? <Text style={styles.body}>No completed deliveries yet.</Text> : null}
        {deliveries.data?.history.map((item) => <View key={item.id} style={rider.queueItem}>
          <Text style={styles.label}>{short(item.id)} · {item.name}</Text>
          <Text style={styles.body}>{item.date ? new Date(item.date).toLocaleDateString() : 'Date unavailable'} · {payout(item.payout)}</Text>
        </View>)}
      </View>
    </> : null}
    {screen === 'Overview' ? <DeviceAccessGate label="Rider earnings" autoPrompt={false}>
      <RiderEarnings userId={userId} openProfile={openProfile} openDeliveries={() => navigate('Deliveries')}
        openWallet={() => router.push({ pathname: '/role-wallet', params: { type: 'rider' } })} />
    </DeviceAccessGate> : null}
    {screen === 'Messages' ? <WorkspaceMessages role="rider" userId={userId} initialOrder={chatId} scrollToTop={scrollToTop} /> : null}
    {screen === 'Referrals' ? <MerchantReferrals /> : null}
  </>;
}

function ActiveDelivery({ order, position, busy, refresh, run, openChat }: {
  order: RiderDelivery; position: RiderPoint | null; busy: boolean; refresh: () => void;
  run: (action: () => Promise<string | undefined>, success: string) => Promise<void>; openChat: () => void;
}) {
  const pickup = order.status === 'ready_for_pickup';
  const returning = order.status === 'return_in_transit';
  const delivering = order.status === 'out_for_delivery';
  const destination = pickup || returning ? order.pickup : order.dropoff;
  const otherStop = pickup || returning ? order.dropoff : order.pickup;
  const [arrived, setArrived] = useState(false);
  const [code, setCode] = useState('');
  const [showIssue, setShowIssue] = useState(false);
  const [issue, setIssue] = useState<typeof issueActions[number][0]>('failed');
  const [reason, setReason] = useState('');
  const [schedule, setSchedule] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const [mapError, setMapError] = useState('');
  const [MapPanel, setMapPanel] = useState<typeof import('./RiderMap').RiderMap | null>(null);

  async function showMap() {
    setMapError('');
    setMapOpen(true);
    if (MapPanel) return;
    try { const { RiderMap } = await import('./RiderMap'); setMapPanel(() => RiderMap); }
    catch { setMapError('The in-app map needs the latest RSS Foods build. You can still open directions.'); }
  }

  function externalMaps() {
    const links = riderDirections(destination.point, destination.address);
    if (!links) return;
    const open = (url: string, fallback?: string) => {
      void Linking.openURL(url).catch(() => fallback ? Linking.openURL(fallback) : Promise.reject(new Error('Maps unavailable')))
        .catch(() => setMapError('Could not open a navigation app.'));
    };
    if (Platform.OS === 'web') { open(links.google); return; }
    const native = Platform.OS === 'ios' ? { text: 'Apple Maps', onPress: () => open(links.apple, links.google) }
      : { text: 'Open pin in a map app', onPress: () => open(links.androidPin, links.google) };
    Alert.alert('Open directions', destination.name, [{ text: 'Cancel', style: 'cancel' }, native,
      { text: 'Google Maps', onPress: () => Platform.OS === 'android'
        ? open(links.googleAndroid, links.google) : open(links.google) }]);
  }

  return <View style={styles.card}>
    <View style={rider.between}>
      <Text style={styles.label}>Delivery {short(order.id)}</Text><Text style={rider.pill}>{status(order.status)}</Text>
    </View>
    <DeliverySteps step={pickup ? 1 : 2} />
    <Text style={rider.stopLabel}>{returning ? 'RETURN TO STORE' : pickup ? 'PICKUP' : 'DROPOFF'}</Text>
    <Text style={styles.heading}>{destination.name}</Text>
    <Text style={styles.body}>{destination.address || (destination.point ? 'Saved map pin' : 'Address unavailable. Contact the order team.')}</Text>
    <Text style={styles.body}>Delivery payout {payout(order.payout)}</Text>
    <View style={styles.row}>
      {destination.point ? <Button title={mapOpen ? 'Hide map' : 'View map'} secondary action={() => mapOpen ? setMapOpen(false) : void showMap()} /> : null}
      {destination.point || destination.address ? <Button title="Open in maps" action={externalMaps} /> : null}
      <Call name={pickup || returning ? 'store' : 'customer'} phone={destination.phone} />
    </View>
    {mapError ? <Text accessibilityRole="alert" style={styles.error}>{mapError}</Text> : null}
    {mapOpen && destination.point && MapPanel ? <RiderMapBoundary>
      <MapPanel destination={destination.point} position={position} name={destination.name} otherStop={otherStop.point} otherName={otherStop.name} />
    </RiderMapBoundary> : null}
    {pickup ? <View style={rider.queueItem}>
      <Text style={styles.label}>Pickup verification</Text>
      {!arrived ? <Button title="I’m at the store" disabled={busy} action={() => setArrived(true)} /> : <>
        <Text style={styles.body}>Show this pickup code to the merchant so they can verify the handoff.</Text>
        <Text style={rider.code}>{order.pickupCode || 'Code unavailable'}</Text>
        <Button title="Check pickup status" secondary disabled={busy} action={refresh} />
      </>}
    </View> : null}
    {delivering ? <View style={rider.queueItem}>
      <Text style={styles.label}>Delivery confirmation</Text>
      <Field accessibilityLabel="Customer delivery code" placeholder="4-digit customer code" keyboardType="number-pad" value={code}
        onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 4))} editable={!busy} />
      <Button title="Complete delivery" disabled={busy || code.length !== 4} action={() => void run(
        () => riderAction('settle_completed_order', order.id, { p_delivery_code: code }), 'Delivery completed.')} />
    </View> : null}
    {returning || (!pickup && !delivering) ? <Text style={styles.body}>Contact the agent to coordinate the next step.</Text> : null}
    <View style={styles.row}><Button title="Order messages" secondary action={openChat} /><Call name="agent" phone={order.agent?.phone} />
      {!pickup && !returning ? order.backupPhones.map((phone, index) => <Call key={phone} name={`backup contact ${index + 1}`} phone={phone} />) : null}
    </View>
    {order.items.length ? <View style={rider.queueItem}><Text style={styles.label}>Order items</Text>
      {order.items.map((item) => <Text key={item.id} style={styles.body}>{item.quantity} × {item.name}</Text>)}
    </View> : null}
    {pickup ? <Button title="Release pickup" secondary disabled={busy} action={() => Alert.alert('Release this pickup?',
      'The delivery will return to the queue.', [{ text: 'Keep pickup', style: 'cancel' },
        { text: 'Release', style: 'destructive', onPress: () => void run(() => riderAction('rider_release_ready_order_assignment', order.id), 'Pickup released.') }])} /> : null}
    {delivering ? <Button title={showIssue ? 'Close delivery issue form' : 'Problem with this delivery?'} secondary disabled={busy} action={() => setShowIssue(!showIssue)} /> : null}
    {showIssue && delivering ? <View style={rider.queueItem}>
      <View style={styles.row}>{issueActions.map(([id, label]) => <Button key={id} title={label} secondary={issue !== id} disabled={busy} action={() => setIssue(id)} />)}</View>
      {issue === 'reschedule' ? <Field accessibilityLabel="New delivery time in Lagos" placeholder="YYYY-MM-DD HH:MM (Lagos)"
        value={schedule} onChangeText={setSchedule} editable={!busy} /> : null}
      <Field accessibilityLabel="Reason" placeholder="Reason" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} multiline />
      <Button title="Save delivery update" disabled={busy || !reason.trim()} action={() => void run(async () => {
        const date = schedule.trim().replace(' ', 'T');
        if (issue === 'reschedule' && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date) || !(Date.parse(date + '+01:00') > Date.now()))) {
          throw new Error('Enter a future Lagos delivery time as YYYY-MM-DD HH:MM.');
        }
        return riderAction('rider_report_delivery_issue', order.id, { p_action: issue, p_reason: reason.trim(),
          p_scheduled_at: issue === 'reschedule' ? date + '+01:00' : null });
      }, 'Delivery update saved.')} />
    </View> : null}
  </View>;
}

function DeliverySteps({ step }: { step: number }) {
  return <View style={rider.steps} accessibilityLabel={['Request offered', 'Pickup', 'Delivery', 'Complete'][step]}>
    {['Request', 'Pickup', 'Delivery', 'Complete'].map((item, index) => <View key={item} style={{ flex: 1, gap: 4 }}>
      <View style={[rider.step, index <= step && rider.stepActive]} />
      <Text style={rider.tabText}>{item}</Text>
    </View>)}
  </View>;
}

class RiderMapBoundary extends Component<PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <Text style={styles.error} accessibilityRole="alert">The in-app map is unavailable. Use Open in maps for directions.</Text>;
    return this.props.children;
  }
}

function Call({ name, phone }: { name: string; phone?: string | null }) {
  const number = phone?.replace(/[^+\d]/g, '') ?? '';
  if (!/^\+?\d{7,15}$/.test(number)) return null;
  return <Button title={`Call ${name}`} secondary action={() => {
    void Linking.openURL('tel:' + number).catch(() => Alert.alert('Could not open the dialer', number));
  }} />;
}

function RiderEarnings({ userId, openProfile, openDeliveries, openWallet }: { userId: string; openProfile: () => void; openDeliveries: () => void; openWallet: () => void }) {
  const load = useCallback(() => loadRiderEarnings(userId), [userId]);
  const { data, loading, error, retry } = usePublicData(load, null);
  return <>
    {loading ? <Text style={styles.body}>Loading rider earnings…</Text> : null}
    {error ? <Text style={styles.error}>{error}</Text> : null}
    {data ? <>
      <View style={rider.overviewHero}>
        <Text style={rider.overviewEyebrow}>YOUR RIDER PROGRESS</Text>
        <Text style={rider.overviewTitle}>{data.dayTrips ? 'You are moving orders forward.' : 'Ready for your next delivery?'}</Text>
        <Text style={rider.overviewCopy}>Use today’s progress and earnings to decide when to go online and accept another delivery.</Text>
        <Button title="View delivery queue" action={openDeliveries} />
      </View>
      <View style={rider.metricGrid}>
        <View style={rider.metric}><Text style={rider.metricValue}>{data.dayTrips ?? '—'}</Text><Text style={rider.metricLabel}>Today’s trips</Text></View>
        <View style={rider.metric}><Text style={rider.metricValue}>{payout(data.todayEarnings)}</Text><Text style={rider.metricLabel}>Today’s earnings</Text></View>
        <View style={rider.metric}><Text style={rider.metricValue}>{data.weekTrips ?? '—'}</Text><Text style={rider.metricLabel}>Last 7 days</Text></View>
      </View>
      <View style={styles.card}>
        <View style={rider.between}><Text style={styles.label}>Rider wallet balance</Text><Text style={rider.pill}>Available</Text></View>
        <Text style={styles.heading}>{payout(data.balance)}</Text>
        <Text style={styles.body}>Your settled rider earnings. Last 7 days earned {payout(data.weekEarnings)}.</Text>
        <Button title="Withdraw to bank" action={openWallet} />
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>Delivery history</Text>
        <Text style={styles.body}>{data.allTrips ?? 'Unavailable'} completed deliveries all time.</Text>
        <Text style={styles.body}>Keep location on while working so nearby requests can reach you.</Text>
      </View>
    </> : null}
    <Button title="Refresh overview" secondary disabled={loading} action={retry} />
    <Button title="Edit contact details" secondary action={openProfile} />
  </>;
}

const rider = StyleSheet.create({
  workspaceHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  workspaceName: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  hero: { backgroundColor: '#282045', padding: 19, borderRadius: 21, gap: 5 },
  eyebrow: { color: '#ffbc86', fontSize: 11, letterSpacing: 1.4, fontWeight: '800' },
  title: { color: 'white', fontSize: 28, fontWeight: '800' },
  subtitle: { color: '#efe8f4', fontSize: 14 },
  tabs: { flexDirection: 'row', backgroundColor: '#f5f0f8', borderRadius: 14, padding: 4 },
  tab: { flex: 1, minHeight: 50, justifyContent: 'center', alignItems: 'center', gap: 4, borderRadius: 10 },
  selected: { backgroundColor: '#ffe9d6' },
  tabText: { fontSize: 11, fontWeight: '700', color: '#443950' },
  overviewHero: { backgroundColor: '#282045', borderRadius: 19, padding: 18, gap: 8 },
  overviewEyebrow: { color: '#ffbc86', fontSize: 11, letterSpacing: 1.3, fontWeight: '800' },
  overviewTitle: { color: 'white', fontSize: 23, lineHeight: 28, fontWeight: '800' },
  overviewCopy: { color: '#efe8f4', fontSize: 14, lineHeight: 20, marginBottom: 4 },
  metricGrid: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, minHeight: 86, justifyContent: 'center', padding: 12, borderRadius: 14, backgroundColor: '#fff1e2', gap: 4 },
  metricValue: { color: '#282045', fontSize: 18, fontWeight: '800' },
  metricLabel: { color: '#645a70', fontSize: 11, fontWeight: '700' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  pill: { paddingVertical: 5, paddingHorizontal: 9, borderRadius: 9, overflow: 'hidden', backgroundColor: '#eee8f5', color: '#49326a', fontWeight: '700' },
  online: { backgroundColor: '#daefe2', color: '#145839' },
  queueItem: { paddingTop: 10, borderTopColor: '#ede5e0', borderTopWidth: 1, gap: 8 },
  stopLabel: { color: '#8b3b13', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  code: { fontSize: 29, color: '#282045', fontWeight: '800', letterSpacing: 5 },
  notice: { backgroundColor: '#e3f3e8', color: '#13523a', padding: 10, borderRadius: 8 },
  steps: { flexDirection: 'row', gap: 5 },
  step: { height: 4, backgroundColor: '#ebe3ef', borderRadius: 4 },
  stepActive: { backgroundColor: '#e98336' },
});
