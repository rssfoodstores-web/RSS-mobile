import { backend, coordinates } from './backend';

export type RiderPoint = { lat: number; lng: number };
type Contact = { full_name: string | null; phone: string | null };
type Destination = { name: string; phone: string | null; address: string | null; point: RiderPoint | null };
const currentStatuses = ['ready_for_pickup', 'out_for_delivery', 'return_in_transit', 'delivery_failed', 'rescheduled'];
export const handoffStatuses = ['ready_for_pickup', 'out_for_delivery', 'return_in_transit'];
function checked<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw error;
  return data;
}

function first<T>(relation: T | T[] | null): T | null {
  return Array.isArray(relation) ? relation[0] ?? null : relation;
}

export function riderPoint(value: unknown): RiderPoint | null {
  if (typeof value === 'string' && value.trim().startsWith('{')) {
    try { return riderPoint(JSON.parse(value)); } catch { return null; }
  }
  const direct = value as { lat?: number; lng?: number; latitude?: number; longitude?: number } | null;
  try {
    const point = direct && typeof direct === 'object' && ('lat' in direct || 'latitude' in direct)
      ? { lat: direct.lat ?? direct.latitude, lng: direct.lng ?? direct.longitude } : coordinates(value);
    const { lat, lng } = point;
    return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
      && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  } catch { return null; }
}

export async function loadRiderDeliveries(userId: string) {
  const db = backend();
  const [active, recent, alerts] = await Promise.all([
    db.from('orders').select('id,merchant_id,status,pickup_code,delivery_location,delivery_address_snapshot,contact_numbers,customer:customer_id(full_name,phone),agent:assigned_agent_id(full_name,phone),order_financials(rider_share_kobo),order_items(id,quantity,products(name))')
      .eq('rider_id', userId).in('status', currentStatuses).order('rider_assigned_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }),
    db.from('orders').select('id,merchant_id,created_at,delivery_verified_at,order_financials(rider_share_kobo)')
      .eq('rider_id', userId).in('status', ['completed', 'delivered'])
      .order('delivery_verified_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(8),
    db.from('notifications').select('id,title,message,created_at').eq('user_id', userId)
      .or('read.is.null,read.eq.false').or('action_url.eq./rider,action_url.like./rider/*').order('created_at', { ascending: false }).limit(8),
  ]);
  const orders = checked(active) ?? [];
  const history = recent.data ?? [];
  const ids = [...new Set([...orders, ...history].map((item) => item.merchant_id).filter((id): id is string => typeof id === 'string'))];
  const [shops, people] = ids.length ? await Promise.all([
    db.from('merchants').select('id,store_name,business_address,phone,location').in('id', ids),
    db.from('profiles').select('id,full_name,address,phone,location').in('id', ids),
  ]) : [null, null];
  const stores = new Map(shops?.data?.map((item) => [item.id, item]));
  const profiles = new Map(people?.data?.map((item) => [item.id, item]));
  function pickup(id: string | null): Destination {
    const store = id ? stores.get(id) : undefined;
    const profile = id ? profiles.get(id) : undefined;
    return { name: store?.store_name || profile?.full_name || 'Merchant', phone: store?.phone || profile?.phone || null,
      address: store?.business_address || profile?.address || null, point: riderPoint(store?.location) ?? riderPoint(profile?.location) };
  }
  return {
    deliveries: orders.map((order) => {
      const customer = first(order.customer as unknown as Contact | Contact[] | null);
      const agent = first(order.agent as unknown as Contact | Contact[] | null);
      const phones = Array.isArray(order.contact_numbers) ? [...new Set(order.contact_numbers
        .filter((value): value is string => typeof value === 'string' && Boolean(value.trim())).map((value) => value.trim()))] : [];
      const dropoff: Destination = { name: customer?.full_name || 'Customer', phone: phones[0] ?? customer?.phone ?? null,
        address: order.delivery_address_snapshot?.address_label || null, point: riderPoint(order.delivery_location) };
      return { id: order.id, status: order.status, pickup: pickup(order.merchant_id), dropoff, backupPhones: phones.slice(1), agent,
        pickupCode: order.status === 'ready_for_pickup' ? order.pickup_code : null,
        payout: first(order.order_financials)?.rider_share_kobo ?? null,
        items: (order.order_items ?? []).map((item) => ({ id: item.id, quantity: item.quantity,
          name: first(item.products as unknown as { name: string } | { name: string }[] | null)?.name || 'Item' })) };
    }),
    history: history.map((order) => ({ id: order.id, name: pickup(order.merchant_id).name,
      date: order.delivery_verified_at ?? order.created_at, payout: first(order.order_financials)?.rider_share_kobo ?? null })),
    historyError: recent.error?.message ?? '',
    alerts: alerts.data ?? [],
    alertsUnavailable: Boolean(alerts.error),
  };
}
export type RiderDelivery = Awaited<ReturnType<typeof loadRiderDeliveries>>['deliveries'][number];
export type RiderOffer = { id: string; merchant_name: string | null; merchant_address: string | null; rider_payout_kobo: number | null };

export async function loadRiderOffers(point: RiderPoint): Promise<RiderOffer[]> {
  return checked(await backend().rpc('fetch_rider_delivery_offers', { p_lat: point.lat, p_lng: point.lng })) ?? [];
}

export async function recordRiderLocation(userId: string, point: RiderPoint) {
  checked(await backend().from('profiles').update({ location: `POINT(${point.lng} ${point.lat})` }).eq('id', userId));
}

export async function markRiderAlertRead(userId: string, id: string) {
  checked(await backend().from('notifications').update({ read: true }).eq('user_id', userId).eq('id', id));
}

type DeliveryAction = 'claim_ready_order' | 'settle_completed_order' | 'rider_release_ready_order_assignment' | 'rider_report_delivery_issue';
export async function riderAction(action: DeliveryAction, orderId: string, args: Record<string, string | null> = {}) {
  const result = checked(await backend().rpc(action, { p_order_id: orderId, ...args }));
  if (!result?.success) throw new Error(result?.error || 'The delivery could not be updated.');
  return result.message as string | undefined;
}

export async function loadRiderEarnings(userId: string) {
  const db = backend();
  const todayDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Lagos' }).format(new Date());
  const today = new Date(todayDate + 'T00:00:00+01:00').toISOString();
  const week = new Date(Date.parse(today) - 6 * 86400000).toISOString();
  const completed = () => db.from('orders').select('id', { count: 'exact', head: true }).eq('rider_id', userId).in('status', ['completed', 'delivered']);
  const [day, weekly, all, wallet] = await Promise.all([
    completed().gte('delivery_verified_at', today), completed().gte('delivery_verified_at', week), completed(),
    db.from('wallets').select('id,balance').eq('owner_id', userId).eq('type', 'rider').maybeSingle(),
  ]);
  const payouts = wallet.data ? await db.from('ledger_entries').select('created_at,amount')
    .eq('wallet_id', wallet.data.id).eq('description', 'Rider payout for order').gte('created_at', week).gt('amount', 0) : null;
  const entries = payouts?.data ?? [];
  const sum = (from: string) => wallet.error || payouts?.error ? null
    : entries.filter((item) => Date.parse(item.created_at) >= Date.parse(from)).reduce((total, item) => total + Number(item.amount), 0);
  return { dayTrips: day.count, weekTrips: weekly.count, allTrips: all.count, balance: wallet.error ? null : wallet.data?.balance ?? 0,
    todayEarnings: sum(today), weekEarnings: sum(week) };
}
