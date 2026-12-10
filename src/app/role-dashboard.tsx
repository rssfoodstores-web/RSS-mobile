import { Pressable, Text, View } from '../lib/themedNative';
import { Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';
import type { ComponentRef } from 'react';
import { type ScrollView } from 'react-native';
import { DashboardSwitcher, useDashboards } from '../lib/DashboardSwitcher';
import { AgentDashboard } from '../lib/AgentDashboard';
import { MerchantDashboard } from '../lib/MerchantDashboard';
import { RiderDashboard } from '../lib/RiderDashboard';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { useShop } from '../lib/shop';
import { Button, Page, styles } from '../lib/ui';
import { useWorkspaceBack } from '../lib/workspaceNavigation';

export default function RoleDashboard() {
  const { session, loading } = useShop();
  const { role } = useLocalSearchParams<{ role?: string }>();
  if (loading) return <LoadingAnimation label="Loading dashboard" fullScreen />;
  if (!session) return <Redirect href="/login" />;
  return <Workspace key={session.user.id} userId={session.user.id} role={role} />;
}

function Workspace({ userId, role }: { userId: string; role?: string }) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const dashboards = useDashboards(userId);
  const selected = dashboards.items?.find((item) => item.id === role);
  const approved = selected?.status === 'approved';
  useWorkspaceBack(() => {}, !approved);
  if (!dashboards.items && !dashboards.error) return <LoadingAnimation label="Loading dashboard" fullScreen />;
  if (!selected) return <Page>
    <Text style={styles.heading}>Dashboard unavailable</Text>
    <Text style={styles.body}>{dashboards.error ? 'Your roles could not be checked.' : 'This role is unavailable for your account.'}</Text>
    {dashboards.error ? <Button title="Retry" action={dashboards.retry} /> : null}
    <Button title="Customer dashboard" secondary action={() => router.replace('/account')} />
  </Page>;
  const openProfile = () => router.push({ pathname: '/profile', params: { role: selected.id } });
  const scrollToTop = () => scroll.current?.scrollTo({ y: 0, animated: false });
  if (selected.id === 'merchant' && approved) return <Page scrollRef={scroll}>
    <Stack.Screen options={{ headerShown: false }} />
    <MerchantDashboard userId={userId} scrollToTop={scrollToTop}
      workspaceSwitcher={<DashboardSwitcher current="merchant" compact rolePill {...dashboards} />} />
  </Page>;
  return <Page scrollRef={scroll}>
    <Stack.Screen options={{ headerShown: !['rider', 'agent'].includes(selected.id), title: selected.title + ' dashboard', headerRight: () =>
      <Pressable accessibilityRole="button" hitSlop={10} onPress={openProfile}><Text style={styles.link}>Profile</Text></Pressable>,
    }} />
    {!(selected.status === 'approved' && ['rider', 'agent'].includes(selected.id)) ?
      <DashboardSwitcher key={selected.id} current={selected.id} compact={selected.status === 'approved'} {...dashboards} /> : null}
    {selected.id === 'agent' && selected.status === 'approved' ? <AgentDashboard userId={userId}
      scrollToTop={() => scroll.current?.scrollTo({ y: 0, animated: true })} openProfile={openProfile}
      workspaceSwitcher={<DashboardSwitcher current="agent" compact rolePill {...dashboards} />} />
      : selected.id === 'rider' && selected.status === 'approved' ? <RiderDashboard userId={userId}
          scrollToTop={() => scroll.current?.scrollTo({ y: 0, animated: true })} openProfile={openProfile}
          workspaceSwitcher={<DashboardSwitcher current="rider" compact rolePill {...dashboards} />} /> : <>
    <Text style={styles.heading}>{selected.title} overview</Text>
    <View style={styles.card}>
      <Text style={styles.label}>Application status</Text>
      <Text style={styles.body}>{selected.status === 'approved' ? 'Approved'
        : selected.status === 'pending' ? 'Pending review'
        : selected.status?.replaceAll('_', ' ') || 'Status unavailable'}</Text>
      <Text style={styles.body}>{selected.status === 'approved' ? selected.description
        : 'Check back here for updates to your application.'}</Text>
    </View>
    <Button title="Edit profile" secondary action={openProfile} />
    </>}
  </Page>;
}
