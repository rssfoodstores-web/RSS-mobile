import 'react-native-url-polyfill/auto';
import { createClient, processLock } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

declare const process: { env: { EXPO_PUBLIC_SUPABASE_URL?: string; EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string } };

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const storage = Platform.OS === 'web' ? undefined : {
  getItem: SecureStore.getItemAsync,
  setItem: SecureStore.setItemAsync,
  removeItem: SecureStore.deleteItemAsync,
};

export const supabase = url && key ? createClient(url, key, {
  auth: { storage, lock: processLock, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' },
}) : null;

export function backend() {
  if (!supabase) throw new Error('The RSS Foods backend is not configured.');
  return supabase;
}

export const money = (kobo: number) => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN',
}).format(kobo / 100);

export type Address = { id: string; label: string; address: string; location: unknown };
export type Product = { id: string; name: string; image_url: string | null; price: number; stock_level: number; total_count: number; category?: string; merchant_id?: string; distance_km?: number | null; storeName?: string | null; isSale?: boolean };
export type Line = { product: Product; quantity: number };

export function coordinates(location: unknown) {
  if (typeof location === 'object' && location && 'coordinates' in location && Array.isArray(location.coordinates)) {
    const [lng, lat] = location.coordinates;
    if (Number.isFinite(lng) && Number.isFinite(lat)) return { lng, lat };
  }
  if (typeof location === 'string') {
    const point = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(location);
    if (point) return { lng: Number(point[1]), lat: Number(point[2]) };
    if (/^[0-9a-f]{42,}$/i.test(location) && location.length % 2 === 0) {
      const bytes = Uint8Array.from(location.match(/../g) ?? [], (byte) => parseInt(byte, 16));
      const view = new DataView(bytes.buffer);
      const littleEndian = view.getUint8(0) === 1;
      const type = view.getUint32(1, littleEndian);
      const offset = type & 0x20000000 ? 9 : 5;
      if ((type & 0xffff) === 1 && view.byteLength >= offset + 16) {
        const lng = view.getFloat64(offset, littleEndian);
        const lat = view.getFloat64(offset + 8, littleEndian);
        if (Number.isFinite(lng) && Number.isFinite(lat)) return { lng, lat };
      }
    }
  }
  throw new Error('Choose an address with a valid delivery location.');
}

export function checkoutUrl(value: unknown) {
  if (typeof value === 'string') {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname.endsWith('.monnify.com') && !url.username && !url.password && !url.port) {
      return url.toString();
    }
  }
  throw new Error('Monnify did not return a valid checkout link.');
}

export function message(error: unknown) {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message : 'Something went wrong. Please try again.';
}
