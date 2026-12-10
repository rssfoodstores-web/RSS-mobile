import { Text, View } from '../lib/themedNative';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { backend } from '../lib/backend';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { RoleApplicationForm } from '../lib/RoleApplicationForm';
import { RoleIllustration } from '../lib/RoleIllustration';
import { useShop } from '../lib/shop';
import { Button, Page, styles } from '../lib/ui';
import { loadRoleRegistrationSettings } from '../lib/roleRegistrationSettings';

const roles = [
  {
    title: 'Merchant', id: 'merchant', table: 'merchants',
    description: 'List your products, receive orders, and prepare them for pickup.',
    requirements: 'Have your store details, identity or business documents, and a photo of your premises ready.',
  },
  {
    title: 'Rider', id: 'rider', table: 'rider_profiles',
    description: 'Pick up orders from merchants and deliver them to customers.',
    requirements: 'You’ll need a live photo, government ID, vehicle documents, and guarantor details.',
  },
  {
    title: 'Agent', id: 'agent', table: 'agent_profiles',
    description: 'Help local merchants get started and coordinate orders with merchants and riders.',
    requirements: 'Have your government ID, bank details, and two guarantors’ details ready.',
  },
] as const;

type Role = typeof roles[number];
type ApplicationStatus = Partial<Record<Role['table'], string | null>>;

export default function RegisterRole() {
  const { session, loading } = useShop();
  if (loading) return <LoadingAnimation label="Loading roles" variant="account" fullScreen />;
  if (!session) return <Redirect href={{ pathname: '/login', params: { next: 'register-role' } }} />;
  const user = session.user;
  const name = typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '';
  return <RoleApplications key={user.id} userId={user.id} email={user.email ?? ''} name={name} phone={user.phone ?? ''} />;
}

function RoleApplications({ userId, email, name, phone }: { userId: string; email: string; name: string; phone: string }) {
  const [statuses, setStatuses] = useState<ApplicationStatus>({});
  const [selected, setSelected] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState<Role | null>(null);
  const [allowMultipleRoles, setAllowMultipleRoles] = useState(true);
  const [hasRegisteredRole, setHasRegisteredRole] = useState(false);
  const refreshStatuses = useRef<(() => void) | null>(null);

  useFocusEffect(useCallback(() => {
    let currentRequest = 0;
    async function refresh() {
      const request = ++currentRequest;
      try {
        const client = backend();
        const [registrationSettings, roleRows, ...results] = await Promise.all([
          loadRoleRegistrationSettings(),
          backend().from('user_roles').select('role').eq('user_id', userId),
          ...roles.map(async ({ table }) => {
          const { data, error } = await client.from(table).select('status').eq('id', userId).maybeSingle();
          return { table, status: data?.status ?? null, exists: data !== null, error };
          }),
        ]);
        if (request !== currentRequest) return;
        setAllowMultipleRoles(registrationSettings.allowMultipleRoles);
        setStatuses((current) => ({ ...current, ...Object.fromEntries(results.filter((result) => !result.error).map(({ table, status }) => [table, status])) }));
        const registered = results.some((result) => result.exists) || (roleRows.data ?? []).some((row) => roles.some((role) => role.id === row.role));
        setHasRegisteredRole(registered);
        if (!registrationSettings.allowMultipleRoles && registered) setSelected(null);
        setError(results.some((result) => result.error) || Boolean(roleRows.error) ? 'Some application statuses could not be loaded.' : '');
      } catch {
        if (request === currentRequest) setError('Application statuses could not be loaded.');
      } finally {
        if (request === currentRequest) setLoading(false);
      }
    }
    refreshStatuses.current = () => { void refresh(); };
    void refresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      currentRequest++;
      refreshStatuses.current = null;
      listener.remove();
    };
  }, [userId]));

  if (!loading && !allowMultipleRoles && hasRegisteredRole) return <Page>
    <Text style={styles.heading}>Role registration unavailable</Text>
    <Text style={styles.body}>This account already has an operational role registered.</Text>
    <Button title="Back to account" action={() => router.back()} />
  </Page>;

  return <Page>
    <Text style={styles.heading}>{applying && selected ? `${selected.title} application` : 'Register for a role'}</Text>
    {submitted ? <View style={styles.card}>
      <Text style={styles.label}>Application submitted</Text>
      <Text style={styles.body}>Your {submitted.title.toLowerCase()} application is pending review. Check its status here.</Text>
      <Button title="Back to roles" action={() => setSubmitted(null)} />
    </View> : applying && selected ? <RoleApplicationForm role={selected.id} email={email} name={name} phone={phone}
      onBack={() => setApplying(false)} onSubmit={() => {
        setStatuses((current) => ({ ...current, [selected.table]: 'pending' }));
        setApplying(false);
        setSubmitted(selected);
        setSelected(null);
      }} /> : !selected ? <>
      <Text style={styles.body}>Choose a role to see what you’ll do and what you’ll need.</Text>
      {loading ? <LoadingAnimation label="Checking applications" variant="account" size={64} /> : null}
      {roles.map((role) => {
        const status = statuses[role.table];
        return <View key={role.table} style={styles.card}>
          <View style={[styles.row, { alignItems: 'center' }]}>
            <RoleIllustration role={role.id} />
            <Text style={styles.label}>{role.title}</Text>
          </View>
          <Text style={styles.body}>{role.description}</Text>
          {status ? <Text style={styles.label}>{status === 'pending' ? 'Pending review' : `Status: ${status.replaceAll('_', ' ')}`}</Text> : null}
          <Button title={status ? `View ${role.title.toLowerCase()} application` : `Learn about the ${role.title.toLowerCase()} role`}
            secondary action={() => setSelected(role)} />
        </View>;
      })}
    </> : <View style={styles.card}>
      <View style={[styles.row, { alignItems: 'center' }]}>
        <RoleIllustration role={selected.id} />
        <Text style={styles.label}>{selected.title}</Text>
      </View>
      <Text style={styles.body}>{selected.description}</Text>
      <Text style={styles.body}>{selected.requirements}</Text>
      {statuses[selected.table] ? <Text style={styles.label}>{statuses[selected.table] === 'pending' ? 'Pending review'
        : `Application status: ${statuses[selected.table]?.replaceAll('_', ' ')}`}</Text>
        : <Button title="Start application" disabled={loading || statuses[selected.table] === undefined} action={() => setApplying(true)} />}
      <Button title="Choose another role" secondary action={() => setSelected(null)} />
    </View>}
    {error && !applying ? <>
      <Text style={styles.error} accessibilityRole="alert">{error}</Text>
      <Button title="Retry status check" secondary disabled={loading} action={() => {
        setLoading(true);
        refreshStatuses.current?.();
      }} />
    </> : null}
  </Page>;
}
