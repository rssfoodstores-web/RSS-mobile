import { Pressable, Text, View } from './themedNative';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useRef, useState } from 'react';
import { Modal, StyleSheet } from 'react-native';
import { backend } from './backend';
import { Button, styles } from './ui';
import { workspaceNames, workspaceRoute, type WorkspaceRole } from './workspaceNavigation';
import { loadRoleRegistrationSettings } from './roleRegistrationSettings';

const dashboards = [
  { id: 'rider', title: 'Rider', table: 'rider_profiles', description: 'Pick up and deliver customer orders.' },
  { id: 'merchant', title: 'Merchant', table: 'merchants', description: 'Manage your store, products, and orders.' },
  { id: 'agent', title: 'Agent', table: 'agent_profiles', description: 'Support merchants and coordinate order fulfillment.' },
] as const;

type Dashboard = typeof dashboards[number] & { status: string | null };

export function useDashboards(userId: string) {
  const [items, setItems] = useState<Dashboard[] | null>(null);
  const [canRegisterRole, setCanRegisterRole] = useState(true);
  const [error, setError] = useState(false);
  const refresh = useRef<(() => void) | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    let request = 0;
    async function load() {
      const started = ++request;
      try {
        const client = backend();
        const [roles, profiles, registrationSettings] = await Promise.all([
          client.from('user_roles').select('role').eq('user_id', userId),
          Promise.all(dashboards.map(async (role) => {
            const { data, error } = await client.from(role.table).select('id,status').eq('id', userId).maybeSingle();
            return { ...role, status: data?.status ?? null, exists: data !== null, error };
          })),
          loadRoleRegistrationSettings(),
        ]);
        if (!active || started !== request) return;
        const registered = profiles.filter((role) => role.exists || roles.data?.some((row) => row.role === role.id));
        setItems(registered);
        setCanRegisterRole(registrationSettings.allowMultipleRoles ? registered.length < dashboards.length : registered.length === 0);
        setError(Boolean(roles.error || profiles.some((role) => role.error)));
      } catch {
        if (active && started === request) setError(true);
      }
    }
    refresh.current = () => { void load(); };
    void load();
    return () => { active = false; refresh.current = null; };
  }, [userId]));
  return { items, error, canRegisterRole, retry: () => { setError(false); refresh.current?.(); } };
}

export function DashboardSwitcher({ items, current, error, retry, compact, fromProfile, rolePill }: {
  items: Dashboard[] | null; current?: WorkspaceRole; error: boolean; retry: () => void;
  compact?: boolean; fromProfile?: boolean; rolePill?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!items?.length && !error) return null;
  const showRolePill = rolePill || compact;
  function select(role?: WorkspaceRole) {
    setOpen(false);
    if (fromProfile) router.dismissTo(workspaceRoute(current));
    router.replace(workspaceRoute(role));
  }

  return <View style={compact && !error ? switcher.compact : styles.card}>
    {!compact ? <Text style={styles.label}>{current ? workspaceNames[current] : 'Customer'} dashboard</Text> : null}
    {items?.length ? showRolePill ? <Pressable accessibilityRole="button" accessibilityLabel="Switch workspace"
      accessibilityState={{ expanded: open }} onPress={() => setOpen(true)} style={switcher.rolePill}>
      <Ionicons name="swap-horizontal" size={17} color="#853d0e" />
      <Text style={styles.link}>{current ? workspaceNames[current] : 'Customer'}</Text>
      <Ionicons name="chevron-down" size={14} color="#853d0e" />
    </Pressable> : <Button title="Switch dashboard" secondary action={() => setOpen(true)} /> : null}
    {error ? <Button title="Retry loading dashboards" secondary action={retry} /> : null}
    <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
      <View style={switcher.overlay}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Close dashboard choices"
          onPress={() => setOpen(false)} />
        <View accessibilityViewIsModal style={switcher.sheet}>
          <Text accessibilityRole="header" style={styles.heading}>Switch dashboard</Text>
          {[
            { id: undefined, title: 'Customer', description: 'Shop and manage your orders.', status: null },
            ...(items ?? []),
          ].map(({ id, title, description, status }) => <Pressable key={id ?? 'customer'}
            accessibilityRole="button" accessibilityState={{ selected: current === id, disabled: current === id }}
            disabled={current === id} onPress={() => select(id)}
            style={[styles.card, current === id && switcher.selected]}>
            <Text style={styles.label}>{title}{current === id ? ' · Current' : ''}{status === 'pending' ? ' · Pending' : ''}</Text>
            <Text style={styles.body}>{description}</Text>
          </Pressable>)}
          <Button title="Close" secondary action={() => setOpen(false)} />
        </View>
      </View>
    </Modal>
  </View>;
}

const switcher = StyleSheet.create({
  compact: { alignSelf: 'flex-end' },
  rolePill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12,
    borderRadius: 24, backgroundColor: '#fff0e1' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#21193380' },
  sheet: { padding: 20, paddingBottom: 32, gap: 10, backgroundColor: 'white', borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  selected: { backgroundColor: '#fff0e1', borderColor: '#f58220' },
});
