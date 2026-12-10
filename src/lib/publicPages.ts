import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { message } from './backend';

export const site = 'https://www.myrss.com.ng';

export function publicUrl(value: string) {
  try {
    const url = new URL(value, site);
    if (url.username || url.password) return null;
    if (['https:', 'tel:', 'mailto:'].includes(url.protocol)) return url.href;
  } catch {}
  return null;
}

export async function openPublicUrl(value: string) {
  const url = publicUrl(value);
  if (!url) throw new Error('This link is unavailable.');
  await Linking.openURL(url);
}

export function usePublicData<T>(load: () => Promise<T>, initial: T) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(load).then((value) => {
      if (active) { setData(value); setError(''); }
    }).catch((error) => {
      if (active) setError(message(error));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [load, revision]);
  return { data, loading, error, retry: () => { setLoading(true); setRevision((value) => value + 1); } };
}
