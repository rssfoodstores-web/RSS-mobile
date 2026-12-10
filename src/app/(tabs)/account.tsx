import { Pressable, Text, View } from '../../lib/themedNative';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { backend, message } from '../../lib/backend';
import { getCustomerProfile, type CustomerProfile } from '../../lib/customerProfile';
import { DashboardSwitcher, useDashboards } from '../../lib/DashboardSwitcher';
import { LoadingAnimation } from '../../lib/LoadingAnimation';
import { PlacedPromotions, useLivePromotionCampaigns } from '../../lib/PromotionCard';
import { useShop } from '../../lib/shop';
import { Button, Page, styles } from '../../lib/ui';

export default function Account() {
  const { session, loading } = useShop();
  if (loading) return <LoadingAnimation label="Loading account" fullScreen />;
  if (!session) return <Page>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>Sign in to RSS Foods</Text>
      <Text style={styles.body}>Track your orders, manage delivery addresses and access your wallet.</Text>
      <Button title="Sign in" action={() => router.push({ pathname: '/login', params: { next: 'account' } })} />
    </View>
  </Page>;
  const user = session.user;
  const name = typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '';
  return <AccountDetails key={user.id} userId={user.id} fallbackName={name} contact={user.email ?? user.phone ?? ''} />;
}

function AccountDetails({ userId, fallbackName, contact }: { userId: string; fallbackName: string; contact: string }) {
  const dashboards = useDashboards(userId);
  const promotions = useLivePromotionCampaigns();
  const [promotionError, setPromotionError] = useState('');
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [orders, setOrders] = useState<{ id: string; status: string }[]>([]);
  const [profileError, setProfileError] = useState('');
  const [ordersError, setOrdersError] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [signOutError, setSignOutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const name = profile?.full_name?.trim() || fallbackName.trim() || 'My account';

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.allSettled([
      getCustomerProfile(userId),
      backend().from('orders').select('id,status').eq('customer_id', userId)
        .in('status', ['awaiting_agent_acceptance', 'awaiting_merchant_confirmation', 'processing', 'ready_for_pickup', 'out_for_delivery', 'rescheduled'])
        .order('created_at', { ascending: false }).limit(5),
    ]).then(([profileResult, orderResult]) => {
      if (!active) return;
      if (profileResult.status === 'fulfilled') setProfile(profileResult.value);
      setProfileError(profileResult.status === 'rejected' ? 'Personal details could not be refreshed.' : '');
      if (orderResult.status === 'fulfilled' && !orderResult.value.error) {
        setOrders(orderResult.value.data ?? []);
        setOrdersError(false);
      } else setOrdersError(true);
      setOrdersLoading(false);
    });
    return () => { active = false; };
  }, [userId]));

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError('');
    try {
      const { error } = await backend().auth.signOut();
      if (error) throw error;
      router.navigate('/');
    } catch (error) { setSignOutError(message(error)); }
    finally { setSigningOut(false); }
  }

  return <Page>
    <View style={account.header}>
      <View style={account.identity}>
        {profile?.avatar_url ? <Image source={{ uri: profile.avatar_url }} style={account.avatar} />
          : <View style={account.placeholder}><Ionicons name="person-outline" size={22} color="#9a4719" /></View>}
        <View style={account.details}>
          <Text accessibilityRole="header" style={account.name}>{name}</Text>
          {contact ? <Text numberOfLines={2} style={styles.body}>{contact}</Text> : null}
        </View>
      </View>
      <DashboardSwitcher {...dashboards} compact rolePill />
    </View>
    <PlacedPromotions campaigns={promotions} placement="customer_overview" onError={(cause) => setPromotionError(message(cause))} />
    {promotionError ? <Text accessibilityRole="alert" style={styles.error}>{promotionError}</Text> : null}
    <View style={account.orderCard}>
      <Ionicons name={orders.length ? 'cube-outline' : 'basket-outline'} size={24} color="#ffca9f" />
      <Text style={account.orderTitle}>{orders[0]?.status === 'out_for_delivery' ? 'Your order is on the way'
        : orders.length ? 'Your order is in progress' : ordersLoading ? 'Checking your orders…'
          : ordersError ? 'Check your orders' : 'Ready to shop?'}</Text>
      <Text style={account.orderText}>{orders.length ? 'Order #' + orders[0].id.slice(0, 8).toUpperCase()
        : ordersError ? 'We couldn’t refresh your order summary.' : 'Find groceries and essentials for delivery.'}</Text>
      <Button title={orders.length ? 'Track order' : ordersError ? 'View orders' : 'Continue shopping'} action={() => {
        if (orders[0]) router.push({ pathname: '/orders', params: { orderId: orders[0].id } });
        else if (ordersError) router.push('/orders');
        else router.navigate('/');
      }} />
    </View>
    <Text accessibilityRole="header" style={styles.label}>Shopping and delivery</Text>
    <View style={account.group}>
      <AccountLink title="Orders" detail="Track deliveries and review past orders" icon="receipt-outline" action={() => router.push('/orders')} />
      <AccountLink title="Delivery addresses" detail="Set where you want your orders delivered" icon="location-outline"
        action={() => router.push({ pathname: '/address', params: { next: 'account' } })} />
    </View>
    <Text accessibilityRole="header" style={styles.label}>Account settings</Text>
    <View style={account.group}>
      <AccountLink title="Personal details" detail="Edit your name, phone and sign-in settings" icon="person-outline" action={() => router.push('/profile')} />
      <AccountLink title="Wallet & gift cards" detail="Manage your customer wallet and gift cards" icon="wallet-outline" action={() => router.push('/wallet')} />
      <AccountLink title="Affiliate link" detail="Share RSS Foods and view your referral activity" icon="link-outline" action={() => router.push('/affiliate')} />
      {dashboards.canRegisterRole ? <AccountLink title="Register for a role" detail="Apply as a merchant, rider or agent" icon="briefcase-outline" action={() => router.push('/register-role')} /> : null}
    </View>
    {profileError ? <Text accessibilityRole="alert" style={styles.error}>{profileError}</Text> : null}
    <Button title={signingOut ? 'Signing out…' : 'Sign out'} secondary disabled={signingOut} action={() => void signOut()} />
    {signOutError ? <Text accessibilityRole="alert" style={styles.error}>{signOutError}</Text> : null}
  </Page>;
}

function AccountLink({ title, detail, icon, action }: {
  title: string; detail: string; icon: keyof typeof Ionicons.glyphMap; action: () => void;
}) {
  return <Pressable accessibilityRole="button" onPress={action} style={({ pressed }) => [account.link, pressed && styles.dim]}>
    <View style={account.linkIcon}><Ionicons name={icon} size={21} color="#9a4719" /></View>
    <View style={account.details}><Text style={styles.label}>{title}</Text><Text style={account.detail}>{detail}</Text></View>
    <Ionicons name="chevron-forward" size={18} color="#6e625a" />
  </Pressable>;
}

const account = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  name: { fontSize: 20, color: '#282045', fontWeight: '800' },
  orderCard: { backgroundColor: '#282045', borderRadius: 18, padding: 17, gap: 9 },
  orderTitle: { color: 'white', fontSize: 23, fontWeight: '800' },
  orderText: { color: '#f1e8f5', fontSize: 14, marginBottom: 3 },
  group: { borderRadius: 15, borderWidth: 1, borderColor: '#eee1d8', backgroundColor: 'white', paddingHorizontal: 12 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, minHeight: 62 },
  linkIcon: { width: 39, height: 39, borderRadius: 12, backgroundColor: '#fff1e2', alignItems: 'center', justifyContent: 'center' },
  identity: { flex: 1, minWidth: 175, flexDirection: 'row', alignItems: 'center', gap: 9 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  placeholder: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff1e2', alignItems: 'center', justifyContent: 'center' },
  details: { flex: 1, gap: 4 },
  detail: { fontSize: 13, color: '#645a70' },
});
