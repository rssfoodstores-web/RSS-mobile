import { Pressable, ScrollView, Text, TextInput, View } from './themedNative';
import { LoadingAnimation } from './LoadingAnimation';
import { router, useFocusEffect, useLocalSearchParams, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, StyleSheet } from 'react-native';
import { backend, coordinates, message, supabase, type Product } from './backend';
import { addStoreDetails, loadDeliveryRates, loadProductReviews, type DeliveryRates } from './catalog';
import { ProductCard } from './ProductCard';
import type { ProductReviewSummary } from './productReviews';
import { useShop } from './shop';
import { FeaturedAds } from './FeaturedAds';
import { PlacedPromotions, PromotionCard, useLivePromotionCampaigns } from './PromotionCard';
import { Button, Page, styles } from './ui';

type Hero = {
  title: string;
  media_url: string;
  button_text: string | null;
  button_url: string | null;
};

const categories = [
  ['All Products', null], ['Fresh Produce', 'fresh_produce'], ['Tubers & Flours', 'tubers'],
  ['Grains & Cereals', 'grains'], ['Oils & Essentials', 'oils'], ['Spices & Condiments', 'spices'],
  ['Meat & Frozen', 'proteins'], ['Packaged Foods', 'packaged'], ['Specialty Picks', 'specialty'],
] as const;

export default function Home() { return <Catalog />; }

const states = ['Abia','Adamawa','Akwa Ibom','Anambra','Bauchi','Bayelsa','Benue','Borno','Cross River','Delta','Ebonyi','Edo','Ekiti','Enugu','FCT','Gombe','Imo','Jigawa','Kaduna','Kano','Katsina','Kebbi','Kogi','Kwara','Lagos','Nasarawa','Niger','Ogun','Ondo','Osun','Oyo','Plateau','Rivers','Sokoto','Taraba','Yobe','Zamfara'];

export function Catalog({ initialMode = 'retail' }: { initialMode?: 'retail' | 'wholesale' }) {
  const { category: routeCategory } = useLocalSearchParams<{ category?: string }>();
  const pathname = usePathname();
  const { address: savedAddress, guestLocation, setDeliveryPicker, wishlist } = useShop();
  const address = savedAddress ?? guestLocation;
  const campaigns = useLivePromotionCampaigns();
  const [promotionError, setPromotionError] = useState('');
  const showPromotionError = (cause: unknown) => setPromotionError(message(cause));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [state, setState] = useState('');
  const [sort, setSort] = useState('default');
  const [hero, setHero] = useState<Hero | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(categories.find(([, slug]) => slug === routeCategory)?.[1] ?? null);
  const [salesType, setSalesType] = useState<'retail' | 'wholesale'>(initialMode);
  const [limit, setLimit] = useState(20);
  const [deliveryAddressId, setDeliveryAddressId] = useState<string | null>(categories.find(([, slug]) => slug === routeCategory)?.[1] ?? null);
  const [rates, setRates] = useState<DeliveryRates | null>(null);
  const [reviews, setReviews] = useState<Record<string, ProductReviewSummary>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    setBusy(true);
    setError('');
    void (async () => {
      try {
        const client = backend();
        if (address) void loadDeliveryRates().then((value) => { if (active) setRates(value); }).catch(() => undefined);
        if (address && (sort === 'default' || sort === 'nearest')) {
          const { lat, lng } = coordinates(address.location);
          const response = await Promise.all(Array.from({ length: limit / 20 }, (_, index) => client.rpc('nearby_catalog', {
            p_lat: lat, p_lng: lng, p_category: category, p_states: state ? [state] : null, p_search: query || null,
            p_sales_type: salesType, p_offset: index * 20,
          })));
          const failure = response.find((page) => page.error)?.error;
          if (failure) throw failure;
          const rows: Product[] = response.flatMap((page) => page.data ?? []).filter((item) => item.stock_level > 0);
          const enriched = await addStoreDetails(rows, address);
          if (active) {
            setProducts(enriched);
            setDeliveryAddressId(address.id);
            setHasMore(Number(rows[0]?.total_count) > limit);
          }
        } else {
          let listing = client.from('products').select('id,name,image_url,price,stock_level,category,merchant_id', { count: 'exact' })
            .eq('status', 'approved').gt('stock_level', 0).not('active_pricing_id', 'is', null).eq('sales_type', salesType)
            .order(sort === 'low' || sort === 'high' ? 'price' : 'created_at', { ascending: sort === 'low' }).order('id').limit(limit);
          if (state) listing = listing.eq('state', state);
          if (category) listing = listing.eq('category', category);
          if (query) listing = listing.or(['name', 'description', 'seo_title'].map((field) => field + '.ilike.' + JSON.stringify('%' + query + '%')).join(','));
          const { data, count, error } = await listing;
          if (error) throw error;
          const enriched = await addStoreDetails((data ?? []).map((row) => ({ ...row, total_count: count ?? 0 })), address);
          if (active) {
            setProducts(enriched);
            setDeliveryAddressId(address?.id ?? null);
            setHasMore((count ?? 0) > limit);
          }
        }
      } catch (error) {
        if (active) setError(message(error));
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => { active = false; };
  }, [address, category, query, salesType, limit, sort, state]));

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void Promise.all([
      backend().from('hero_carousel_slides').select('title,media_url,button_text,button_url,marketing_mode')
        .eq('placement', 'storefront').eq('is_active', true).eq('media_type', 'image')
        .or('marketing_mode.is.null,marketing_mode.not.in.(cook_off,discount_bundles)')
        .order('sort_order').order('created_at').limit(1).maybeSingle(),
      backend().from('app_settings').select('value').eq('key', 'storefront_hero_default_slide').maybeSingle(),
    ]).then(([slideResponse, settingResponse]) => {
      const setting = settingResponse.data?.value;
      const fallback = setting && typeof setting === 'object' && !Array.isArray(setting)
        ? setting as Record<string, unknown>
        : null;
      const data = slideResponse.data?.media_url ? slideResponse.data : fallback;
      if (!active || !data || typeof data.media_url !== 'string' || !data.media_url) return;
      if (data.marketing_mode === 'cook_off' || data.marketing_mode === 'discount_bundles') return;
      try {
        const media = new URL(data.media_url, 'https://www.myrss.com.ng');
        const buttonUrl = new URL(typeof data.button_url === 'string' ? data.button_url : '/', 'https://www.myrss.com.ng');
        if (/^\/(cook-off|discount-bundles)(\/|$)/.test(buttonUrl.pathname)) return;
        if (media.protocol === 'https:' && !media.username && !media.password) {
          setHero({
            title: typeof data.title === 'string' ? data.title : 'Fresh and healthy food',
            media_url: media.href,
            button_text: typeof data.button_text === 'string' ? data.button_text : 'Shop now',
            button_url: typeof data.button_url === 'string' ? data.button_url : '/retail',
          });
        }
      } catch {
        // Leave the bundled storefront banner visible if the remote URL is invalid.
      }
    });
    return () => { active = false; };
  }, []);

  async function openHero() {
    try {
      const url = new URL(hero?.button_url ?? '/retail', 'https://www.myrss.com.ng');
      if (url.protocol !== 'https:' || url.username || url.password) return;
      if (['myrss.com.ng', 'www.myrss.com.ng'].includes(url.hostname) && ['/retail', '/wholesale'].includes(url.pathname)) {
        setSalesType(url.pathname === '/wholesale' ? 'wholesale' : 'retail');
        setLimit(20);
        return;
      }
      if (['myrss.com.ng','www.myrss.com.ng'].includes(url.hostname)) {
        if (/^\/(cook-off|discount-bundles)(\/|$)/.test(url.pathname)) return;
        if (url.pathname === '/promotions') { router.push('/promotions'); return; }
        if (url.pathname === '/register') { router.push('/register'); return; }
        const promotionId = url.pathname.match(/^\/promotions\/([^/]+)$/)?.[1];
        if (promotionId) { router.push({ pathname: '/promotions/[id]', params: { id: promotionId } }); return; }
      }
      await Linking.openURL(url.href);
    } catch (error) {
      setError(message(error));
    }
  }

  useEffect(() => {
    let active = true;
    void loadProductReviews(products.map((product) => product.id)).then((value) => {
      if (active) setReviews(value);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [products]);

  const submitSearch = () => { setLimit(20); setQuery(search.trim()); };

  return <>
    <Page>
      <View style={shop.header}>
        <Image source={require('../../assets/rss-logo.png')} style={shop.logo} resizeMode="contain" accessibilityLabel="RSS Foods" />
        <Pressable accessibilityRole="button" accessibilityLabel="Delivery address" style={shop.location}
          onPress={() => setDeliveryPicker('shop')}>
          <Ionicons name="location-outline" size={21} color="#a54400" />
          <View style={shop.locationCopy}>
            <Text style={shop.locationLabel}>Deliver to</Text>
            <Text style={shop.locationValue} numberOfLines={1}>{address?.label ?? 'Choose location'}</Text>
          </View>
          <Ionicons name="chevron-down" size={13} color="#303030" />
        </Pressable>
      </View>
      <View style={shop.search}>
        <Ionicons name="search-outline" size={22} color="#6b6b6b" />
        <TextInput style={shop.searchInput} placeholder="Search groceries and essentials" placeholderTextColor="#676767"
          accessibilityLabel="Search groceries and essentials" returnKeyType="search" value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} />
        <Pressable accessibilityRole="button" accessibilityLabel="Search" style={shop.searchButton} onPress={submitSearch}>
          <Ionicons name="arrow-forward" color="#24201c" size={21} />
        </Pressable>
      </View>
      <PlacedPromotions campaigns={campaigns} placement="site_banner" onError={showPromotionError} />
      {pathname.startsWith('/retail') || pathname.startsWith('/wholesale') ? <PlacedPromotions campaigns={campaigns}
        placement={pathname.startsWith('/wholesale') ? 'wholesale_banner' : 'retail_banner'} onError={showPromotionError} /> : null}
      {promotionError ? <Text accessibilityRole="alert" style={styles.error}>{promotionError}</Text> : null}
      {!query && !category ? <PlacedPromotions campaigns={campaigns} placement="home_hero" onError={showPromotionError} fallback={<View style={shop.heroCard}>
        <Image source={hero ? { uri: hero.media_url } : require('../../assets/storefront-hero.jpg')}
          resizeMode="cover" style={shop.hero} accessibilityIgnoresInvertColors />
        <View style={shop.heroCopy}>
          <Text style={shop.heroTitle}>{hero?.title ?? 'Fresh & Healthy Organic Food'}</Text>
          <Pressable style={shop.heroButton} accessibilityRole="button" onPress={() => void openHero()}>
            <Text style={shop.segmentText}>{hero?.button_text ?? 'Shop now'}</Text>
            <Ionicons name="arrow-forward" size={17} color="#241c16" />
          </Pressable>
        </View>
      </View>} /> : null}
      <View style={shop.segments}>
        {(['retail', 'wholesale'] as const).map((mode) => <Pressable key={mode} accessibilityRole="button"
          accessibilityState={{ selected: salesType === mode }} style={[shop.segment, salesType === mode && shop.selected]}
          onPress={() => { setLimit(20); setSalesType(mode); }}>
          <Text style={shop.segmentText}>{mode === 'retail' ? 'Retail' : 'Wholesale'}</Text>
        </Pressable>)}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={shop.categoryRow}>
        {categories.map(([label, value]) => <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: category === value }}
          onPress={() => {
            if (value) router.push({ pathname: salesType === 'retail' ? '/retail/category/[category]' : '/wholesale/category/[category]', params: { category: value } });
            else { setLimit(20); setCategory(null); }
          }} style={[shop.category, category === value && shop.selected]}>
          <Text style={shop.categoryText}>{label}</Text>
        </Pressable>)}
      </ScrollView>
      <Button title={filtersOpen ? 'Hide filters' : 'Filter and sort'} secondary action={() => setFiltersOpen(!filtersOpen)} />
      {filtersOpen ? <View style={styles.card}>
        <Text style={styles.label}>Sort products</Text>
        <View style={styles.row}>
          {([['Newest', 'newest'], ['Nearest', 'nearest'], ['Price low to high', 'low'], ['Price high to low', 'high']] as const)
            .map(([label, value]) => <Button key={value} title={label} secondary={sort !== value}
              disabled={value === 'nearest' && !address} action={() => { setLimit(20); setSort(value); }} />)}
        </View>
        <Text style={styles.label}>Filter by state</Text>
        <ScrollView horizontal contentContainerStyle={shop.categoryRow}>
          {['', ...states].map((name) => <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: state === name }}
            onPress={() => { setLimit(20); setState(name); }} style={[shop.category, state === name && shop.selected]}>
            <Text style={shop.categoryText}>{name || 'All states'}</Text>
          </Pressable>)}
        </ScrollView>
      </View> : null}
      <Text style={styles.heading}>{query ? 'Search results' : salesType === 'retail' ? 'Fresh products' : 'Wholesale products'}</Text>
      {busy ? <LoadingAnimation label="Loading products" /> : null}
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      {!busy && !error && !products.length ? <Text style={styles.body}>No products found.</Text> : null}
      {wishlist.error ? <Text accessibilityRole="alert" style={styles.error}>{wishlist.error}</Text> : null}
      <View style={shop.grid}>
        {products.slice(0, 4).map((product) => <ProductCard key={product.id} product={product} rates={address && deliveryAddressId === address.id ? rates : null} reviews={reviews[product.id]} />)}
      </View>
      {products.length ? <PlacedPromotions campaigns={campaigns} placement="product_inline" onError={showPromotionError} /> : null}
      {products.length > 4 ? <View style={shop.grid}>
        {products.slice(4).map((product) => <ProductCard key={product.id} product={product} rates={address && deliveryAddressId === address.id ? rates : null} reviews={reviews[product.id]} />)}
      </View> : null}
      {hasMore ? <Button title="Show more products" secondary disabled={busy} action={() => setLimit(limit + 20)} /> : null}
      {!query && !category && campaigns.length ? <>
        <Text style={styles.heading}>Featured promotions</Text>
        {campaigns.slice(0, 3).map((item) => <PromotionCard key={item.id} item={item} onError={showPromotionError} />)}
      </> : null}
      {!query && !category ? <FeaturedAds /> : null}
    </Page>
  </>;
}

const shop = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  logo: { width: 102, height: 44 },
  location: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, backgroundColor: '#fff5eb', borderRadius: 10, maxWidth: '63%' },
  locationCopy: { flexShrink: 1 },
  locationLabel: { fontSize: 11, color: '#6e655f' },
  locationValue: { fontSize: 13, fontWeight: '700', color: '#28211a' },
  search: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, gap: 9, borderWidth: 1, borderColor: '#dfdcd8', backgroundColor: 'white', borderRadius: 12, minHeight: 48 },
  searchInput: { flex: 1, fontSize: 14, color: '#222' },
  searchButton: { width: 48, height: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f58220', borderTopRightRadius: 11, borderBottomRightRadius: 11 },
  heroCard: { borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#d8e2db', backgroundColor: '#f6faf7' },
  hero: { width: '100%', aspectRatio: 1.9, backgroundColor: '#e5eee7' },
  heroCopy: { padding: 14, gap: 8 },
  heroTitle: { color: '#123d2e', fontWeight: '900', fontSize: 23, lineHeight: 27 },
  heroButton: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f58220', minHeight: 44, alignSelf: 'flex-start', paddingHorizontal: 14, borderRadius: 10 },
  segments: { flexDirection: 'row', backgroundColor: '#f3f1ef', borderRadius: 10, padding: 4, gap: 4 },
  segment: { flex: 1, alignItems: 'center', borderRadius: 8, paddingVertical: 10 },
  selected: { backgroundColor: '#ffe8d2' },
  segmentText: { fontSize: 14, fontWeight: '700', color: '#241c16' },
  categoryRow: { gap: 8 },
  category: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: '#f6f4f1' },
  categoryText: { fontWeight: '600', color: '#382e25', fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
});
