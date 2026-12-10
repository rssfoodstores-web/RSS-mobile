import { Text, View } from '../lib/themedNative';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { backend, message } from '../lib/backend';
import { emailAuthCallback } from '../lib/emailAuth';
import { applyReferralCodeIfNeeded } from '../lib/referrals';
import { signInWithGoogle } from '../lib/google';
import { isValidE164PhoneNumber, normalizePhoneNumber } from '../lib/phone';
import { site } from '../lib/publicPages';
import { Button, Field, Page, styles } from '../lib/ui';

export default function Register() {
  const { ref, next, promotion } = useLocalSearchParams<{ ref?: string; next?: string; promotion?: string }>();
  const [method, setMethod] = useState<'email' | 'phone'>('email');
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const referral = typeof ref === 'string' ? ref.trim().toUpperCase() : '';
  const finish = () => router.dismissTo(promotion ? { pathname: '/promotions/[id]', params: { id: promotion } }
    : next === 'cart' ? '/cart' : next === 'register-role' ? '/register-role' : '/');

  async function register(google = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const client = backend();
      if (google) {
        await signInWithGoogle();
        const { data } = await client.auth.getSession();
        if (data.session) {
          await applyReferralCodeIfNeeded(client, referral || null);
          finish();
        }
        return;
      }
      if (!name.trim()) throw new Error('Enter your full name.');
      if (password.length < 6) throw new Error('Use at least six characters for your password.');
      if (method === 'phone') {
        const phone = normalizePhoneNumber(identifier);
        if (!isValidE164PhoneNumber(phone)) throw new Error('Enter a valid phone number.');
        const response = await fetch(site + '/api/auth/phone-register', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: name.trim(), password: password.trim(), phone, referralCode: referral }),
        });
        const result = await response.json();
        if (!response.ok || !result.user?.phone) throw new Error(result.error ?? 'Phone registration is unavailable.');
        const { error } = await client.auth.signInWithPassword({ phone: result.user.phone, password: password.trim() });
        if (error) throw error;
        finish();
        return;
      }
      const { data, error } = await client.auth.signUp({
        email: identifier.trim().toLowerCase(), password,
        options: { emailRedirectTo: emailAuthCallback(), data: { full_name: name.trim(), referred_by_code: referral || undefined } },
      });
      if (error) throw error;
      if (data.session) finish();
      else setNotice('Check your email and open the verification link on this device.');
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }

  return <Page>
    <Text style={styles.heading}>Create account</Text>
    <View style={styles.row}>
      <Button title="Email" secondary={method !== 'email'} disabled={busy} action={() => { setMethod('email'); setIdentifier(''); }} />
      <Button title="Phone" secondary={method !== 'phone'} disabled={busy} action={() => { setMethod('phone'); setIdentifier(''); }} />
    </View>
    <Field placeholder="Full name" value={name} onChangeText={setName} autoComplete="name" />
    <Field placeholder={method === 'email' ? 'Email address' : 'Phone number'} value={identifier} onChangeText={setIdentifier}
      keyboardType={method === 'email' ? 'email-address' : 'phone-pad'} autoCapitalize="none" />
    <Field placeholder="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
    <Button title={busy ? 'Please wait…' : 'Create account'} disabled={busy || !name.trim() || !identifier.trim() || !password} action={() => void register()} />
    <Button title="Continue with Google" secondary disabled={busy} action={() => void register(true)} />
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Button title="Sign in" secondary action={() => router.dismissTo({ pathname: '/login', params: { next, promotion } })} />
  </Page>;
}
