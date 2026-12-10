import { File, Paths } from 'expo-file-system';

const filename = 'rss-cart-v1';

export function readCart(key = filename): string | null {
  const file = new File(Paths.document, key + '.json');
  return file.exists ? file.textSync() : null;
}

export function writeCart(value: string, key = filename) {
  const file = new File(Paths.document, key + '.json');
  file.write(value);
}
