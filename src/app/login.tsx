import { Pressable, Text, View } from '../lib/themedNative';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Image } from 'react-native';
import { backend, message, supabase } from '../lib/backend';
import { exchangeAuthCode } from '../lib/emailAuth';
import { signInWithGoogle } from '../lib/google';
import { isValidE164PhoneNumber, normalizePhoneNumber } from '../lib/phone';
import { useShop } from '../lib/shop';
import { Button, Field, Page, styles } from '../lib/ui';

export default function Login() {
  const { next, promotion, code, error_description } = useLocalSearchParams<{ next?: string; promotion?: string; code?: string; error_description?: string }>();
  const { session, loading } = useShop();
  const [method, setMethod] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const handledCode = useRef('');
  const callbackFlow = typeof code === 'string' || Boolean(error_description);

  useEffect(() => {
    if (typeof code !== 'string' || handledCode.current === code) return;
    handledCode.current = code;
    void exchangeAuthCode(code).then((kind) => {
      if (kind === 'recovery') router.replace('/reset-password');
      else if (promotion) router.replace({ pathname: '/promotions/[id]', params: { id: promotion } });
      else router.replace(next === 'cart' ? '/cart' : next === 'account' ? '/account' : next === 'register-role' ? '/register-role' : '/');
    }).catch((error) => setError(message(error)));
  }, [code, next, promotion]);

  async function authenticate(google: boolean) {
    setBusy(true);
    setError('');
    try {
      if (google) {
        await signInWithGoogle();
        return;
      }
      const normalized = normalizePhoneNumber(phone);
      if (method === 'phone' && !isValidE164PhoneNumber(normalized)) throw new Error('Enter a valid phone number.');
      const { error } = await backend().auth.signInWithPassword(method === 'phone'
        ? { phone: normalized, password } : { email: email.trim().toLowerCase(), password });
      if (error) throw error;
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!session || callbackFlow) return;
    if (next === 'cart') router.dismissTo('/cart');
    else if (next === 'account') router.dismissTo('/account');
    else if (next === 'register-role') router.dismissTo('/register-role');
    else if (promotion) router.dismissTo({ pathname: '/promotions/[id]', params: { id: promotion } });
  }, [session, next, promotion, callbackFlow]);

  if (loading) return <LoadingAnimation label="Loading sign-in" variant="account" fullScreen />;
  if (session && !callbackFlow) return next === 'cart' || next === 'account' || next === 'register-role' || promotion ? null : <Redirect href="/" />;
  if (callbackFlow) return <Page>
    <Text style={styles.heading}>Account verification</Text>
    <Text style={styles.body}>{error || error_description || (code ? 'Verifying your link…' : 'This link is unavailable or has expired.')}</Text>
    <Button title="Back to sign in" action={() => router.replace('/login')} />
  </Page>;
  return <Page>
    <View style={[styles.card, { padding: 22, gap: 16 }]}>
      <Image source={require('../../assets/rss-logo.png')} style={{ width: 115, height: 58, alignSelf: 'center' }} resizeMode="contain" accessibilityLabel="RSS Foods" />
      <Text style={[styles.heading, { textAlign: 'center' }]}>Sign In</Text>
      <View style={styles.row}>
        <View style={{ flex: 1 }}><Button title="Email" secondary={method !== 'email'} action={() => setMethod('email')} /></View>
        <View style={{ flex: 1 }}><Button title="Phone" secondary={method !== 'phone'} action={() => setMethod('phone')} /></View>
      </View>
      {method === 'email'
        ? <Field accessibilityLabel="Email address" placeholder="Email address" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} />
        : <Field accessibilityLabel="Phone number" placeholder="Phone number" keyboardType="phone-pad" autoComplete="tel" value={phone} onChangeText={setPhone} />}
      <Field accessibilityLabel="Password" placeholder="Password" secureTextEntry={!visible} autoComplete="current-password" value={password} onChangeText={setPassword} />
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={styles.link} onPress={() => setVisible(!visible)}>{visible ? 'Hide password' : 'Show password'}</Text>
        <Text style={styles.link} onPress={() => router.push('/forgot-password')}>Forgot password?</Text>
      </View>
      <Button title={busy ? 'Please wait…' : 'Sign in'} action={() => void authenticate(false)}
        disabled={!supabase || busy || !password || !(method === 'email' ? email.trim() : phone.trim())} />
      <Text style={[styles.body, { textAlign: 'center' }]}>or</Text>
      <Pressable accessibilityRole="button" disabled={!supabase || busy} onPress={() => void authenticate(true)}
        style={[styles.google, (!supabase || busy) && styles.dim]}>
        <Ionicons name="logo-google" size={19} color="#4285f4" />
        <Text style={styles.label}>Continue with Google</Text>
      </Pressable>
      {busy ? <LoadingAnimation label="Signing in" variant="account" size={68} /> : null}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <Text style={[styles.link, { textAlign: 'center' }]} onPress={() => router.push({ pathname: '/register', params: { next, promotion } })}>Create an account</Text>
    </View>
    <Button title="Continue shopping" secondary action={() => router.replace('/')} />
  </Page>;
}
