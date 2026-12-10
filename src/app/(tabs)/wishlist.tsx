import { Text, View } from '../../lib/themedNative';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { ProductCard } from '../../lib/ProductCard';
import { addStoreDetails, loadDeliveryRates, loadProductReviews, type DeliveryRates } from '../../lib/catalog';
import type { Product } from '../../lib/backend';
import type { ProductReviewSummary } from '../../lib/productReviews';
import { useShop } from '../../lib/shop';
import { Button, Page, styles } from '../../lib/ui';
import { LoadingAnimation } from '../../lib/LoadingAnimation';

export default function Wishlist() {
  const { wishlist, address } = useShop();
  const [details, setDetails] = useState<{ addressId: string | null; products: Record<string, Product> }>({ addressId: null, products: {} });
  const [reviews, setReviews] = useState<Record<string, ProductReviewSummary>>({});
  const [rates, setRates] = useState<DeliveryRates | null>(null);
  const refreshWishlist = wishlist.refresh;

  useFocusEffect(useCallback(() => { void refreshWishlist(); }, [refreshWishlist]));

  useFocusEffect(useCallback(() => {
    let active = true;
    const products = wishlist.items;
    void addStoreDetails(products.map((product) => ({ ...product, distance_km: null })), address).then((rows) => {
      if (active) setDetails({ addressId: address?.id ?? null, products: Object.fromEntries(rows.map((item) => [item.id, item])) });
    }).catch(() => undefined);
    void loadProductReviews(products.map((product) => product.id)).then((value) => {
      if (active) setReviews(value);
    }).catch(() => undefined);
    if (address) void loadDeliveryRates().then((value) => {
      if (active) setRates(value);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [address, wishlist.items]));

  return <Page>
    <Text style={styles.heading}>My wishlist</Text>
    {!wishlist.ready ? <LoadingAnimation label="Loading wishlist" variant="cart" /> : null}
    {wishlist.error ? <>
      <Text accessibilityRole="alert" style={styles.error}>{wishlist.error}</Text>
      <Button title="Retry" secondary action={() => void wishlist.refresh()} />
    </> : null}
    {wishlist.ready && !wishlist.items.length && !wishlist.error ? <>
      <Text style={styles.body}>Tap the heart on a product to save it here.</Text>
      <Button title="Browse products" action={() => router.navigate('/')} />
    </> : null}
    <View style={[styles.row, { justifyContent: 'space-between' }]}>
      {wishlist.ready && !wishlist.error ? wishlist.items.map((product) => <ProductCard key={product.id} product={{ ...(details.products[product.id] ?? product), stock_level: product.stock_level }}
        rates={address && details.addressId === address.id ? rates : null} reviews={reviews[product.id]} />) : null}
    </View>
  </Page>;
}
