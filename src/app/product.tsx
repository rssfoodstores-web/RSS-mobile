import { Pressable, ScrollView, Text, View } from '../lib/themedNative';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Image, Modal } from 'react-native';
import { backend, money, type Product } from '../lib/backend';
import type { ProductReviewSummary } from '../lib/productReviews';
import { loadProductReviews } from '../lib/catalog';
import { useShop } from '../lib/shop';
import { Button, Page, styles } from '../lib/ui';
import { usePublicData } from '../lib/publicPages';
import { ProductCard } from '../lib/ProductCard';

type Detail = Product & {
  description?: string; images?: string[]; cooked_images?: string[]; discount_price?: number | string;
  state?: string; weight?: string; has_options?: boolean; options?: { type: string; values: string[] }[];
  nutrition_content?: string[]; health_benefits?: string[]; suggested_combos?: string[]; sales_type?: string;
};

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { lines, addToCart, wishlist } = useShop();
  const [selectedImage, setSelectedImage] = useState<string>();
  const [viewer, setViewer] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selectedOption, setSelectedOption] = useState<string>();
  const [tab, setTab] = useState<'details' | 'reviews'>('details');
  const [added, setAdded] = useState(false);

  const load = useCallback(async () => {
    if (!id) return null;
    const client = backend();
    const { data, error } = await client.from('products').select('*').eq('id', id)
      .eq('status', 'approved').not('active_pricing_id', 'is', null).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const product = { ...data, total_count: 0 } as Detail;
    if (!(product.stock_level > 0)) return { unavailable: true } as const;
    const [related, reviews, merchant] = await Promise.all([
      client.from('products').select('id,name,price,image_url,stock_level,category,merchant_id').eq('category', product.category)
        .eq('sales_type', product.sales_type).eq('status', 'approved').gt('stock_level', 0).not('active_pricing_id', 'is', null).neq('id', id).limit(6),
      loadProductReviews([id]).catch((): Record<string, ProductReviewSummary> => ({})),
      product.merchant_id ? client.from('merchants').select('store_name').eq('id', product.merchant_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    return { product, related: (related.data ?? []).map((row) => ({ ...row, total_count: 0 })), reviews: reviews[id], storeName: merchant.data?.store_name };
  }, [id]);
  const { data, loading, error, retry } = usePublicData(load, null);
  if (loading) return <LoadingAnimation label="Loading product" fullScreen />;
  if (!data) return <Page><Text style={styles.error}>{error || 'Product not found.'}</Text>{error && <Button title="Retry" action={retry} />}</Page>;
  if ('unavailable' in data) return <Page>
    <Text style={styles.heading}>Out of stock</Text>
    <Text style={styles.body}>This product is currently unavailable.</Text>
    <Button title="Browse products" action={() => router.dismissTo('/')} />
  </Page>;

  const { product, related, reviews, storeName } = data;
  const inCart = lines.find((line) => line.product.id === product.id)?.quantity ?? 0;
  const remaining = Math.max(0, Number(product.stock_level ?? 0) - inCart);
  const count = Math.min(quantity, Math.max(1, remaining));
  const discount = Number(product.discount_price);
  const price = discount > 0 && discount < product.price ? discount : product.price;
  const images = [...new Set([product.image_url, ...(Array.isArray(product.images) ? product.images : [])]
    .filter((value): value is string => Boolean(value)))];
  const featured = selectedImage ?? images[0];
  const favorite = wishlist.items.some((item) => item.id === product.id);
  const option = selectedOption ?? product.options?.[0]?.values?.[0];
  const gallery = (values: string[]) => <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
    {values.map((uri, index) => <Pressable key={uri} accessibilityRole="button" accessibilityLabel={'View photo ' + (index + 1)}
      onPress={() => { setSelectedImage(uri); setViewer(true); }}>
      <Image source={{ uri }} style={{ width: 88, height: 88, borderRadius: 10 }} />
    </Pressable>)}
  </ScrollView>;

  return <Page>
    {featured ? <Pressable accessibilityRole="button" accessibilityLabel="Open product photo" onPress={() => setViewer(true)}>
      <Image source={{ uri: featured }} style={[styles.image, { height: 250 }]} resizeMode="contain" />
    </Pressable> : null}
    {images.length > 1 ? gallery(images) : null}
    <Text style={styles.heading}>{product.name}</Text>
    {storeName ? <Text style={styles.body}>{storeName}</Text> : null}
    <Text style={styles.label}>{money(price)}</Text>
    {price !== product.price ? <Text style={[styles.body, { textDecorationLine: 'line-through' }]}>{money(product.price)}</Text> : null}
    <Text style={styles.body}>{product.stock_level > 0 ? 'In stock' : 'Out of stock'}{product.state ? ' · ' + product.state : ''}{product.weight ? ' · ' + product.weight : ''}</Text>
    <Button title={favorite ? 'Remove from wishlist' : 'Save to wishlist'} secondary
      disabled={!wishlist.ready || wishlist.saving.includes(product.id)} action={() => void wishlist.toggle(product)} />
    {wishlist.error ? <Text accessibilityRole="alert" style={styles.error}>{wishlist.error}</Text> : null}
    {product.has_options && Array.isArray(product.options) ? product.options.map((group) => <View key={group.type} style={styles.card}>
      <Text style={styles.label}>{group.type}</Text>
      <View style={styles.row}>{group.values.map((value) => <Button key={value} title={value} secondary={option !== value} action={() => setSelectedOption(value)} />)}</View>
    </View>) : null}
    <View style={[styles.row, { alignItems: 'center' }]}>
      <Button title="−" secondary disabled={count <= 1} action={() => setQuantity(count - 1)} />
      <Text style={styles.label}>{count}</Text>
      <Button title="+" secondary disabled={count >= remaining} action={() => setQuantity(count + 1)} />
    </View>
    <Button title={remaining < 1 ? 'No more stock available' : 'Add to cart'} disabled={remaining < 1}
      action={() => { addToCart({ ...product, price }, count); setAdded(true); }} />
    {added ? <Text accessibilityLiveRegion="polite" style={styles.body}>Added to your cart.</Text> : null}
    <Button title={'View cart (' + inCart + ')'} secondary action={() => router.push('/cart')} />
    <View style={styles.row}>
      <Button title="Description" secondary={tab !== 'details'} action={() => setTab('details')} />
      <Button title={'Reviews' + (reviews?.reviewCount ? ' (' + reviews.reviewCount + ')' : '')} secondary={tab !== 'reviews'} action={() => setTab('reviews')} />
    </View>
    {tab === 'details' ? <>
      {product.description ? <Text style={styles.body}>{product.description}</Text> : null}
      {([['Nutrition', product.nutrition_content], ['Health benefits', product.health_benefits], ['Suggested combinations', product.suggested_combos]] as const)
        .map(([title, values]) => Array.isArray(values) && values.length ? <View key={title} style={styles.card}>
          <Text style={styles.label}>{title}</Text>
          {values.map((value, index) => <Text key={index} style={styles.body}>{value}</Text>)}
        </View> : null)}
      {Array.isArray(product.cooked_images) && product.cooked_images.length ? <><Text style={styles.label}>Serving ideas</Text>{gallery(product.cooked_images)}</> : null}
    </> : reviews?.reviewCount ? <>
      <Text style={styles.label}>{reviews.averageRating.toFixed(1)} ★ · {reviews.reviewCount} verified buyer reviews</Text>
      {reviews.reviews.map((review, index) => <View key={index} style={styles.card}>
        <Text style={styles.label}>{review.customerName} · {review.rating} ★</Text>
        <Text style={styles.body}>{review.comment || 'Rated without a written comment.'}</Text>
      </View>)}
    </> : <Text style={styles.body}>No buyer reviews yet.</Text>}
    {related.length ? <>
      <Text style={styles.label}>Similar products</Text>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>{related.map((item) => <ProductCard key={item.id} product={item} />)}</View>
    </> : null}
    <Modal visible={viewer} onRequestClose={() => setViewer(false)} animationType="fade">
      <Page>
        <Button title="Close photo" secondary action={() => setViewer(false)} />
        {featured ? <Image source={{ uri: featured }} style={{ width: '100%', height: 440 }} resizeMode="contain" /> : null}
        {images.length > 1 ? gallery(images) : null}
      </Page>
    </Modal>
  </Page>;
}
