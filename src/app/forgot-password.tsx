import { Text } from '../lib/themedNative';
import { router } from 'expo-router';
import { useState } from 'react';

import { backend, message } from '../lib/backend';
import { emailAuthCallback } from '../lib/emailAuth';
import { Button, Field, Page, styles } from '../lib/ui';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  async function requestReset() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { error } = await backend().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: emailAuthCallback() });
      if (error) throw error;
      setSent(true);
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  return <Page>
    <Text style={styles.heading}>Forgot password?</Text>
    {sent ? <Text style={styles.body}>If an account exists with this email, you’ll receive a reset link. Open it on this device.</Text> : <>
      <Text style={styles.body}>Enter the email address associated with your account.</Text>
      <Field placeholder="Email address" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Button title={busy ? 'Sending…' : 'Send reset link'} action={() => void requestReset()} disabled={busy || !email.trim()} />
    </>}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Button title="Back to sign in" secondary action={() => router.dismissTo('/login')} />
  </Page>;
}
