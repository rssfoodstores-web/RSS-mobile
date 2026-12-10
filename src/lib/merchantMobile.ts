import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { backend } from './backend';
import { site } from './publicPages';

declare const process: { env: { EXPO_PUBLIC_MERCHANT_API?: string } };

export function merchantResult<T>(response: { data: T; error: { message: string } | null }): T {
  if (response.error) throw response.error;
  return response.data;
}

export function merchantRelation<T>(relation: T | T[] | null): T | null {
  return Array.isArray(relation) ? relation[0] ?? null : relation;
}

export async function merchantRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data: { session }, error } = await backend().auth.getSession();
  if (error || !session) throw new Error('Sign in again to manage your store.');
  const response = await fetch(process.env.EXPO_PUBLIC_MERCHANT_API || `${site}/api/mobile/merchant`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (response.status === 404 && !data) throw new Error('The merchant service is unavailable on this server.');
  if (!response.ok || !data) throw new Error(data?.error || 'Merchant changes are temporarily unavailable.');
  return data as T;
}

export async function uploadMerchantImage(file: { uri: string; name: string }) {
  const ticket = await merchantRequest<{ cloudName: string; apiKey: string; timestamp: number;
    signature: string; folder: string; publicId: string }>({ action: 'sign-image', fileName: file.name });
  if (!/^[\w-]+$/.test(ticket.cloudName)) throw new Error('Image upload could not start.');
  const form = new FormData();
  form.append('file', new File(file.uri), file.name);
  form.append('api_key', ticket.apiKey);
  form.append('timestamp', String(ticket.timestamp));
  form.append('signature', ticket.signature);
  form.append('folder', ticket.folder);
  form.append('public_id', ticket.publicId);
  const response = await expoFetch(`https://api.cloudinary.com/v1_1/${ticket.cloudName}/image/upload`, { method: 'POST', body: form });
  const payload = await response.json().catch(() => null);
  if (!response.ok || typeof payload?.secure_url !== 'string') {
    throw new Error(typeof payload?.error?.message === 'string' ? payload.error.message : `Image upload failed (HTTP ${response.status}).`);
  }
  return payload.secure_url as string;
}
