import { Text } from '../lib/themedNative';
import { router } from 'expo-router';
import { useState } from 'react';

import { backend, message } from '../lib/backend';
import { Button, Field, Page, styles } from '../lib/ui';
import { useShop } from '../lib/shop';

export default function ResetPassword() {
  const { session, loading } = useShop();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (!session || busy) return;
    setBusy(true);
    setError('');
    try {
      if (password.length < 6 || password !== confirmation) throw new Error('Passwords must match and use at least six characters.');
      const { error } = await backend().auth.updateUser({ password });
      if (error) throw error;
      router.dismissTo('/');
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  return <Page>
    <Text style={styles.heading}>Reset password</Text>
    {loading ? <Text style={styles.body}>Checking your session…</Text> : session ? <>
      <Field placeholder="New password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
      <Field placeholder="Confirm new password" value={confirmation} onChangeText={setConfirmation} secureTextEntry autoComplete="new-password" />
      <Button title={busy ? 'Saving…' : 'Save new password'} disabled={busy || !password || !confirmation} action={() => void save()} />
    </> : <>
      <Text style={styles.body}>This recovery session is unavailable. Request a new link to continue.</Text>
      <Button title="Request another link" action={() => router.replace('/forgot-password')} />
    </>}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </Page>;
}
