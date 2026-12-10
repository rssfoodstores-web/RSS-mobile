import { Platform } from 'react-native';
import { backend } from './backend';

export function emailAuthCallback() {
  return Platform.OS === 'web' ? new URL('/login', window.location.href).href : 'rssfoods://login';
}

let latest: { code: string; pending: ReturnType<typeof exchange> } | undefined;

async function exchange(code: string) {
  const { data, error } = await backend().auth.exchangeCodeForSession(code);
  if (error) throw error;
  return 'redirectType' in data && data.redirectType === 'recovery' ? 'recovery' : null;
}

export function exchangeAuthCode(code: string) {
  if (latest?.code === code) return latest.pending;
  const pending = exchange(code);
  latest = { code, pending };
  return pending;
}
