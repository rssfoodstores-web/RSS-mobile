const filename = 'rss-cart-v1';

export function readCart(key = filename): string | null {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}

export function writeCart(value: string, key = filename) {
  if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
}
