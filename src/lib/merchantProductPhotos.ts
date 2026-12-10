import { File, Paths } from 'expo-file-system';
import { Image } from 'react-native';
import { uploadMerchantImage } from './merchantMobile';

export const productPhotoLimit = 8;

export function removeCachedPhoto(uri: string) {
  try {
    if (uri.startsWith(Paths.cache.uri) && uri.startsWith('file:')) new File(uri).delete();
  } catch {
    // The picker or OS may already have removed the temporary file.
  }
}

export async function pickProductPhotos(room: number) {
  const { getDocumentAsync } = await import('expo-document-picker');
  const result = await getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'], copyToCacheDirectory: true, multiple: true,
  });
  if (result.canceled) return { photos: [], skipped: 0 };
  const photos: string[] = [];
  for (const item of result.assets) {
    if (photos.length < room && (item.size ?? 0) <= 30 * 1024 * 1024) photos.push(item.uri);
    else removeCachedPhoto(item.uri);
  }
  return { photos, skipped: result.assets.length - photos.length };
}

export async function uploadProductPhoto(uri: string) {
  if (!new File(uri).exists) throw new Error('Remove this photo and select it again.');
  await Image.getSize(uri).catch(() => { throw new Error('This image cannot be opened. Remove it and select a different photo.'); });
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const context = ImageManipulator.manipulate(uri, { maxWidth: 1600, maxHeight: 1600 });
  try {
    const picture = await context.renderAsync();
    try {
      const compressed = await picture.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      try {
        return await uploadMerchantImage({ uri: compressed.uri, name: 'product-photo.jpg' });
      } finally {
        removeCachedPhoto(compressed.uri);
      }
    } finally {
      picture.release();
    }
  } finally {
    context.release();
  }
}
