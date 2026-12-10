import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { backend } from './backend';
import { exchangeAuthCode } from './emailAuth';

WebBrowser.maybeCompleteAuthSession();

export async function signInWithGoogle() {
  const callback = Platform.OS === 'web' ? new URL('/login', window.location.href).href : 'rssfoods://login';
  const { data, error } = await backend().auth.signInWithOAuth({
    provider: 'google', options: { redirectTo: callback, skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (!data.url) throw new Error('Google sign-in is unavailable.');
  const result = await WebBrowser.openAuthSessionAsync(data.url, callback);
  if (result.type !== 'success') return;
  const redirect = new URL(result.url);
  const code = redirect.searchParams.get('code');
  if (!code) throw new Error(redirect.searchParams.get('error_description') ?? 'Google could not complete sign-in.');
  await exchangeAuthCode(code);
}
