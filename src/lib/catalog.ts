import { groupProductReviewsByProduct, type ProductReviewRow } from './productReviews';
import { backend, coordinates, type Address, type Product } from './backend';

export type DeliveryRates = { baseFareKobo: number; distanceRateKoboPerKm: number };
const defaults: DeliveryRates = { baseFareKobo: 100_000, distanceRateKoboPerKm: 10_000 };

function rate(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : fallback;
}

export async function loadDeliveryRates(): Promise<DeliveryRates> {
  const { data, error } = await backend().from('app_settings').select('value').eq('key', 'delivery_settings').maybeSingle();
  if (error || !data?.value || typeof data.value !== 'object') return defaults;
  return {
    baseFareKobo: rate(data.value.base_fare_kobo, defaults.baseFareKobo),
    distanceRateKoboPerKm: rate(data.value.distance_rate_kobo_per_km, defaults.distanceRateKoboPerKm),
  };
}

function distanceFromStore(destination: ReturnType<typeof coordinates>, location: unknown) {
  try {
    const origin = coordinates(location);
    const radians = Math.PI / 180;
    const lat = (destination.lat - origin.lat) * radians / 2;
    const lng = (destination.lng - origin.lng) * radians / 2;
    const a = Math.sin(lat) ** 2 + Math.cos(origin.lat * radians) * Math.cos(destination.lat * radians) * Math.sin(lng) ** 2;
    return 12742 * Math.asin(Math.sqrt(Math.min(a, 1)));
  } catch {
    return null;
  }
}

export async function addStoreDetails(products: Product[], address: Address | null): Promise<Product[]> {
  const ids = [...new Set(products.flatMap((product) => product.merchant_id ? [product.merchant_id] : []))];
  if (!ids.length) return products;
  const { data } = await backend().from('merchants').select('id,store_name,location').in('id', ids);
  const stores = new Map((data ?? []).map((row) => [row.id, row]));
  const point = address ? coordinates(address.location) : null;
  return products.map((product) => {
    const store = stores.get(product.merchant_id);
    return {
      ...product,
      storeName: store?.store_name ?? null,
      distance_km: point ? product.distance_km ?? distanceFromStore(point, store?.location) : null,
    };
  });
}

export async function loadProductReviews(productIds: string[]) {
  if (!productIds.length) return {};
  const { data, error } = await backend().from('product_reviews')
    .select('product_id,rating,comment,created_at,customer:customer_id(full_name)')
    .in('product_id', productIds).order('created_at', { ascending: false });
  if (error) throw error;
  return groupProductReviewsByProduct((data ?? []) as unknown as ProductReviewRow[]);
}
