import { Pressable, ScrollView, Text, View } from './themedNative';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Modal, StyleSheet } from 'react-native';
import { money, type Product } from './backend';
import { type DeliveryRates } from './catalog';
import { formatProductReviewDate, type ProductReviewSummary } from './productReviews';
import { useShop } from './shop';

export function ProductCard({ product, rates, reviews }: {
  product: Product; rates?: DeliveryRates | null; reviews?: ProductReviewSummary;
}) {
  const { addToCart, lines, wishlist } = useShop();
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(false), 1200);
    return () => clearTimeout(timer);
  }, [added]);
  const favorite = wishlist.items.some((item) => item.id === product.id);
  const heartDisabled = !wishlist.ready || wishlist.saving.includes(product.id);
  const quantity = lines.find((line) => line.product.id === product.id)?.quantity ?? 0;
  const outOfStock = !(product.stock_level > 0);
  const disabled = outOfStock || quantity >= product.stock_level;
  const distance = product.distance_km;
  const fee = distance != null && rates
    ? rates.baseFareKobo + Math.round(distance * rates.distanceRateKoboPerKm) : null;

  return <View style={styles.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={product.name}
      onPress={() => router.push({ pathname: '/product', params: { id: product.id } })}>
      {product.image_url ? <Image source={{ uri: product.image_url }} style={styles.image} resizeMode="cover" />
        : <View style={[styles.image, styles.placeholder]}><Text style={styles.muted}>No image</Text></View>}
      {product.isSale ? <Text style={styles.sale}>Sale</Text> : null}
      <View style={styles.details}>
        {product.category ? <Text style={styles.category}>{product.category.replaceAll('_', ' ')}</Text> : null}
        <Text style={styles.name} numberOfLines={2}>{product.name}</Text>
        {product.storeName ? <Text style={styles.muted} numberOfLines={1}>{product.storeName}</Text> : null}
      </View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{ selected: favorite, disabled: heartDisabled }}
      accessibilityLabel={(favorite ? 'Remove ' : 'Save ') + product.name + (favorite ? ' from wishlist' : ' to wishlist')}
      disabled={heartDisabled} onPress={() => void wishlist.toggle(product)}
      style={[styles.heart, favorite && styles.selectedHeart]}>
      <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={20} color={favorite ? '#fff' : '#413b36'} />
    </Pressable>
    <View style={styles.footer}>
      <Pressable accessibilityRole="button" onPress={() => setReviewsOpen(true)} style={styles.reviewButton}>
        <Ionicons name="star" size={13} color="#a84600" />
        <Text style={styles.muted}>{reviews?.reviewCount
          ? reviews.averageRating.toFixed(1) + ' (' + reviews.reviewCount + ')'
          : 'View reviews'}</Text>
      </Pressable>
      <View style={styles.buy}>
        <Text style={styles.price}>{money(product.price)}</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled }}
          accessibilityLabel={outOfStock ? product.name + ' is out of stock' : disabled ? 'All available stock is in your cart' : 'Add ' + product.name + ' to cart'}
          disabled={disabled} style={[styles.add, disabled && styles.disabled]} onPress={() => { addToCart(product); setAdded(true); }}>
          <Text style={styles.addText}>{outOfStock ? 'Out of stock' : added ? 'Added' : disabled ? 'Stock limit' : 'Add'}</Text>
        </Pressable>
      </View>
      {fee !== null && distance != null ? <View style={styles.delivery}>
        <Ionicons name="car-outline" size={16} color="#57534e" />
        <Text style={[styles.muted, { flex: 1 }]}>Est. delivery {money(fee)} · {distance < 0.1 ? 'Under 100 m' : distance.toFixed(1) + ' km'}</Text>
      </View> : null}
    </View>
    <Modal visible={reviewsOpen} transparent animationType="fade" onRequestClose={() => setReviewsOpen(false)}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <View style={styles.buy}>
            <Text style={[styles.name, { flex: 1 }]}>{product.name} reviews</Text>
            <Pressable accessibilityLabel="Close reviews" accessibilityRole="button" onPress={() => setReviewsOpen(false)} style={styles.reviewButton}>
              <Ionicons name="close" size={24} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            {reviews?.reviewCount ? <>
              <Text style={styles.name}>{reviews.averageRating.toFixed(1)} ★ · {reviews.reviewCount} verified buyer {reviews.reviewCount === 1 ? 'review' : 'reviews'}</Text>
              {reviews.reviews.map((review, index) => <View key={index} style={styles.review}>
                <Text style={styles.name}>{review.customerName} · {review.rating} ★</Text>
                <Text style={styles.muted}>{formatProductReviewDate(review.createdAt)}</Text>
                <Text>{review.comment || 'Rated this item without a written comment.'}</Text>
              </View>)}
            </> : <Text style={styles.muted}>No buyer reviews yet for this product.</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  card: { width: '48%', borderWidth: 1, borderColor: '#ede8e2', backgroundColor: 'white', borderRadius: 16, overflow: 'hidden' },
  image: { width: '100%', aspectRatio: 1, backgroundColor: '#f6f3ef' },
  placeholder: { alignItems: 'center', justifyContent: 'center' },
  sale: { position: 'absolute', top: 8, left: 8, backgroundColor: '#b91c1c', color: 'white', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  heart: { position: 'absolute', top: 8, right: 8, width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  selectedHeart: { backgroundColor: '#d72c43' },
  details: { padding: 10, gap: 5 },
  category: { alignSelf: 'flex-start', backgroundColor: '#f4f1ee', color: '#4c4642', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 12, fontSize: 11, textTransform: 'capitalize' },
  name: { color: '#25211e', fontWeight: '700', fontSize: 14 },
  muted: { color: '#57534e', fontSize: 12, lineHeight: 17 },
  footer: { marginTop: 'auto', paddingHorizontal: 10, paddingBottom: 10, gap: 6 },
  reviewButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4 },
  buy: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  price: { color: '#a84600', fontWeight: '800', fontSize: 15 },
  add: { alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 48, paddingHorizontal: 8, borderRadius: 22, backgroundColor: '#f58220' },
  addText: { color: '#25160c', fontWeight: '800' },
  disabled: { opacity: 0.5 },
  delivery: { flexDirection: 'row', gap: 5, borderTopWidth: 1, borderTopColor: '#ede8e2', paddingTop: 7 },
  backdrop: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#0008' },
  dialog: { maxHeight: '75%', backgroundColor: 'white', borderRadius: 18, padding: 16, gap: 12 },
  review: { borderRadius: 10, backgroundColor: '#f6f3ef', padding: 10, gap: 4 },
});
