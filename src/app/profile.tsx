import { Text, View } from '../lib/themedNative';
import { Redirect, router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { canUpdateAccountPassword } from '../lib/authProviders';
import { useAppTheme } from '../lib/appTheme';
import { backend, message } from '../lib/backend';
import { getCustomerProfile, saveCustomerProfile, type CustomerProfile } from '../lib/customerProfile';
import { DashboardSwitcher, useDashboards } from '../lib/DashboardSwitcher';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { isValidE164PhoneNumber, normalizePhoneNumber } from '../lib/phone';
import { usePublicData } from '../lib/publicPages';
import { useShop } from '../lib/shop';
import { Button, Field, Page, styles } from '../lib/ui';
import { workspaceNames, workspaceRole, workspaceRoute, type WorkspaceRole } from '../lib/workspaceNavigation';

export default function Profile() {
  const { session, loading } = useShop();
  const { role } = useLocalSearchParams<{ role?: string }>();
  if (loading) return <LoadingAnimation label="Loading profile" fullScreen />;
  if (!session) return <Redirect href="/login" />;
  const user = session.user;
  const fallbackName = typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '';
  return <ProfileDetails key={user.id} userId={user.id} email={user.email ?? ''} fallbackName={fallbackName}
    fallbackPhone={user.phone ?? ''} canChangePassword={canUpdateAccountPassword(user)} current={workspaceRole(role)} />;
}

function ProfileDetails({ userId, email, fallbackName, fallbackPhone, canChangePassword, current }: {
  userId: string; email: string; fallbackName: string; fallbackPhone: string; canChangePassword: boolean;
  current?: WorkspaceRole;
}) {
  const load = useCallback(() => getCustomerProfile(userId), [userId]);
  const { data, loading, error, retry } = usePublicData(load, null);
  const dashboards = useDashboards(userId);
  const { mode, setMode } = useAppTheme();
  const navigation = useNavigation();
  const onDone = () => {
    if (!navigation.isFocused()) return;
    if (router.canGoBack()) router.back();
    else router.replace(workspaceRoute(current));
  };
  if (loading) return <LoadingAnimation label="Loading profile" fullScreen />;
  return <Page>
    <Stack.Screen options={{ title: current ? workspaceNames[current] + ' profile' : 'Personal details' }} />
    <Text style={styles.heading}>Personal details</Text>
    <Text style={styles.body}>Update your personal information.</Text>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.label}>Appearance</Text>
      <View style={styles.row}>
        <Button title="Light mode" secondary={mode !== 'light'} selected={mode === 'light'} action={() => setMode('light')} />
        <Button title="Dark mode" secondary={mode !== 'dark'} selected={mode === 'dark'} action={() => setMode('dark')} />
      </View>
    </View>
    <DashboardSwitcher {...dashboards} current={current} fromProfile />
    {error ? <>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <Button title="Retry" action={retry} />
    </> : <ProfileForm userId={userId} email={email} profile={data} fallbackName={fallbackName} fallbackPhone={fallbackPhone} onDone={onDone} />}
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.label}>Account shortcuts</Text>
      <Button title="Manage delivery addresses" secondary action={() => router.push({ pathname: '/address', params: { next: 'profile' } })} />
      {dashboards.canRegisterRole ? <Button title="Register for a role" secondary action={() => router.push('/register-role')} /> : null}
    </View>
    {canChangePassword && <ChangePassword />}
  </Page>;
}

function ProfileForm({ userId, email, profile, fallbackName, fallbackPhone, onDone }: {
  userId: string; email: string; profile: CustomerProfile | null; fallbackName: string; fallbackPhone: string;
  onDone: () => void;
}) {
  const [initial] = useState(() => {
    const [first = '', ...last] = (profile?.full_name?.trim() || fallbackName.trim()).split(/\s+/);
    return { first, last: last.join(' '), company: profile?.company_name ?? '', phone: profile ? profile.phone ?? '' : fallbackPhone };
  });
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function update(field: keyof typeof draft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setNotice('');
    setError('');
  }

  async function save() {
    if (active.current) return;
    const first = draft.first.trim();
    const last = draft.last.trim();
    const phone = draft.phone.trim();
    if (!first || !last) { setError('Enter your first and last name.'); return; }
    if (phone && !isValidE164PhoneNumber(normalizePhoneNumber(phone))) { setError('Enter a valid phone number.'); return; }
    active.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const synced = await saveCustomerProfile(userId, {
        full_name: first + ' ' + last, company_name: draft.company.trim() || null,
        phone: phone ? normalizePhoneNumber(phone) : null,
      });
      if (synced) onDone();
      else setNotice('Profile saved. Your sign-in display name could not be synchronized yet.');
    } catch (error) { setError(message(error)); }
    finally { active.current = false; setBusy(false); }
  }

  return <View style={styles.card}>
    <Text style={styles.label}>First name</Text>
    <Field accessibilityLabel="First name" value={draft.first} onChangeText={(value) => update('first', value)}
      autoComplete="given-name" maxLength={80} editable={!busy} />
    <Text style={styles.label}>Last name</Text>
    <Field accessibilityLabel="Last name" value={draft.last} onChangeText={(value) => update('last', value)}
      autoComplete="family-name" maxLength={120} editable={!busy} />
    <Text style={styles.label}>Company name (optional)</Text>
    <Field accessibilityLabel="Company name" value={draft.company} onChangeText={(value) => update('company', value)}
      maxLength={160} editable={!busy} />
    <Text style={styles.label}>Sign-in email</Text>
    <Text selectable style={styles.body}>{email || 'No email on this account'}</Text>
    <Text style={styles.label}>Phone</Text>
    <Field accessibilityLabel="Phone" value={draft.phone} onChangeText={(value) => update('phone', value)}
      keyboardType="phone-pad" autoComplete="tel" maxLength={30} editable={!busy} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
    <Button title={busy ? 'Saving…' : 'Save changes'} disabled={busy} action={() => void save()} />
    <Button title="Cancel" secondary disabled={busy} action={onDone} />
  </View>;
}

function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function updatePassword() {
    if (active.current) return;
    setSaved(false);
    if (password.length < 6) { setError('Use at least six characters.'); return; }
    if (password !== confirmation) { setError('The passwords do not match.'); return; }
    active.current = true;
    setBusy(true);
    setError('');
    try {
      const { error } = await backend().auth.updateUser({ password });
      if (error) throw error;
      setPassword('');
      setConfirmation('');
      setVisible(false);
      setSaved(true);
    } catch (error) { setError(message(error)); }
    finally { active.current = false; setBusy(false); }
  }

  return <View style={styles.card}>
    <Button title={open ? 'Close password settings' : 'Change password'} secondary disabled={busy} action={() => {
      setOpen(!open);
      setPassword('');
      setConfirmation('');
      setVisible(false);
      setError('');
      setSaved(false);
    }} />
    {open ? <>
      <Field accessibilityLabel="New password" placeholder="New password" value={password}
        onChangeText={setPassword} autoComplete="new-password" secureTextEntry={!visible} editable={!busy} />
      <Field accessibilityLabel="Confirm new password" placeholder="Confirm new password" value={confirmation}
        onChangeText={setConfirmation} autoComplete="new-password" secureTextEntry={!visible} editable={!busy} />
      <Button title={visible ? 'Hide passwords' : 'Show passwords'} secondary disabled={busy} action={() => setVisible(!visible)} />
      <Button title={busy ? 'Updating…' : 'Update password'} disabled={busy || !password || !confirmation} action={() => void updatePassword()} />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {saved ? <Text accessibilityLiveRegion="polite" style={styles.body}>Password updated.</Text> : null}
    </> : null}
  </View>;
}
