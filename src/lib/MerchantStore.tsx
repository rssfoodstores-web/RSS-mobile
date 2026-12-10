import { Pressable, ScrollView, Text, View, SafeAreaView } from './themedNative';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { DeviceAccessGate } from './DeviceAccessGate';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Alert, Clipboard, Image, Keyboard, Modal, Share, StyleSheet } from 'react-native';

import { backend, message, money } from './backend';
import { PRODUCT_CATEGORIES, getDbCategory } from './merchantCategories';
import { merchantRequest, merchantResult } from './merchantMobile';
import { checkProductDraft, type ProductIssueField } from './merchantProductDraft';
import { pickProductPhotos, productPhotoLimit, removeCachedPhoto, uploadProductPhoto } from './merchantProductPhotos';
import { NIGERIAN_STATES } from './nigerianStates';
import { site, usePublicData } from './publicPages';
import { Button, Field, styles } from './ui';

type Option = { type: string; values: string[] };
type CatalogProduct = {
  id: string; name: string; description: string | null; price: number; discount_price: number | null; stock_level: number; created_at: string;
  status: string | null; category: string | null; state: string | null; image_url: string | null; images: string[] | null;
  cooked_images: string[] | null; options: Option[] | null; has_options: boolean; add_tax: boolean; is_perishable: boolean;
  sales_type: 'retail' | 'wholesale'; weight: string | null; tags: string[] | null; seo_title: string | null; seo_description: string | null;
  manufacture_date: string | null; expiry_date: string | null; return_refund_policy: string | null;
  nutrition_content: string[] | null; health_benefits: string[] | null; suggested_combos: string[] | null;
};
const rows = ['All', 'Approved', 'Pending', 'Rejected', 'Out of stock'] as const;
const optionTypes = ['Size', 'Color', 'Weight', 'Material'];
const formSections = ['Listing', 'Options', 'Review'] as const;
const statusText = (status: string | null) => status ? status.replaceAll('_', ' ') : 'Unknown';
const textFields = [
  ['name', 'Product name'], ['description', 'Description'], ['price', 'Base price in naira'], ['discount_price', 'Sale price in naira'],
  ['stock_level', 'Stock quantity'], ['weight', 'Weight'], ['manufacture_date', 'Manufacture date'],
  ['expiry_date', 'Expiry date'], ['return_refund_policy', 'Return and refund policy'], ['tags', 'Tags, separated by commas'],
  ['nutrition_content', 'Nutrition, one entry per line'], ['health_benefits', 'Health benefits, one per line'],
  ['suggested_combos', 'Suggested combinations, one per line'], ['seo_title', 'SEO title'], ['seo_description', 'SEO description'],
] as const;
type TextKey = typeof textFields[number][0];
const optionIssueFields = new Set<ProductIssueField>(['discount_price', 'manufacture_date', 'expiry_date', 'options']);

async function loadLocation(userId: string) {
  const db = backend();
  const [profile, store] = await Promise.all([
    db.from('profiles').select('location_locked,update_requested,location,state,street_address,house_number,zip_code,address').eq('id', userId).maybeSingle(),
    db.from('merchants').select('store_name,location,business_address').eq('id', userId).maybeSingle(),
  ]);
  return { profile: merchantResult(profile), store: merchantResult(store) };
}

export function MerchantProducts({ userId, initialProduct, openLocation, scrollToTop }: {
  userId: string; initialProduct?: string | null; openLocation: () => void; scrollToTop: () => void;
}) {
  const [filter, setFilter] = useState<typeof rows[number]>(initialProduct === 'sold-out' ? 'Out of stock' : 'All');
  const [openingProduct, setOpeningProduct] = useState(initialProduct && initialProduct !== 'sold-out' ? initialProduct : null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<CatalogProduct | null>(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const load = useCallback(async () => {
    const db = backend();
    let query = db.from('products').select('*', { count: 'exact' }).eq('merchant_id', userId);
    if (filter === 'Out of stock') query = query.or('stock_level.lte.0,stock_level.is.null');
    else if (filter !== 'All') query = query.eq('status', filter.toLowerCase());
    const term = search.trim().replace(/[%_]/g, '');
    if (term) query = query.ilike('name', '%' + term + '%');
    const [result, location] = await Promise.all([
      query.order('created_at', { ascending: false }).order('id').range(page * 20, page * 20 + 19),
      loadLocation(userId),
    ]);
    return { products: (merchantResult(result) ?? []) as CatalogProduct[], location, count: result.count ?? 0, filter, search, page };
  }, [userId, filter, search, page]);
  const list = usePublicData(load, null);
  const loadSelected = useCallback(async () => openingProduct ? merchantResult(await backend().from('products').select('*')
    .eq('id', openingProduct).eq('merchant_id', userId).maybeSingle()) as CatalogProduct | null : null, [openingProduct, userId]);
  const detail = usePublicData(loadSelected, null);
  const displayed = selected ?? (detail.data?.id === openingProduct ? detail.data : null);
  const data = list.data?.filter === filter && list.data.search === search && list.data.page === page ? list.data : null;
  const ready = Boolean(data?.location.profile?.location_locked && (data.location.profile.location || data.location.store?.location));
  function close() { setEditing(false); setSelected(null); setOpeningProduct(null); scrollToTop(); }
  async function remove(product: CatalogProduct) {
    if (deleting) return;
    setDeleting(true); setError('');
    try {
      const deleted = merchantResult(await backend().from('products').delete().eq('id', product.id).eq('merchant_id', userId).select('id').maybeSingle());
      if (!deleted) throw new Error('The product could not be removed.');
      close(); list.retry(); setNotice('Product removed.');
    } catch (error) { setError(message(error)); }
    finally { setDeleting(false); }
  }
  if (editing) return <MerchantProductForm key={displayed?.id || 'new'} initial={displayed} storeState={data?.location.profile?.state ?? ''}
    onClose={() => { setEditing(false); scrollToTop(); }} onSave={(id) => {
      close();
      setSearch('');
      setPage(0);
      setFilter('Pending');
      setOpeningProduct(id);
      list.retry();
      setNotice('Product submitted for review.');
    }} />;
  if (openingProduct && !displayed) return <View style={styles.card}>
    <Text style={detail.error ? styles.error : styles.body}>{detail.error || (detail.loading ? 'Loading product…' : 'Product unavailable.')}</Text>
    <Button title="Back to products" secondary action={close} />
  </View>;
  if (displayed) {
    const selected = displayed;
    return <View style={styles.card}>
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
    <Text style={styles.heading}>{selected.name}</Text>
    {!(selected.stock_level > 0) ? <Text style={styles.error} accessibilityRole="alert">Out of stock · Update the quantity to sell this product again.</Text> : null}
    <Text style={styles.body}>{statusText(selected.status)} · {money(selected.price)} · {selected.stock_level} in stock</Text>
    <Text style={styles.body}>{selected.description || 'No description'}</Text>
    {(selected.images?.length ? selected.images : selected.image_url ? [selected.image_url] : []).map((uri, index) =>
      <Image key={uri + index} source={{ uri }} style={styles.image} resizeMode="contain" accessibilityLabel={selected.name} />)}
    <Text style={styles.body}>{statusText(selected.category)} · {selected.state || 'State unavailable'} · {selected.sales_type}</Text>
    {selected.discount_price ? <Text style={styles.body}>Sale price {money(selected.discount_price)}</Text> : null}
    {selected.options?.map((option, index) => <Text key={index} style={styles.body}>{option.type}: {option.values.join(', ')}</Text>)}
    <Text style={styles.label}>Shipping and listing details</Text>
    <Text style={styles.body}>Weight {selected.weight || 'unavailable'} · {selected.is_perishable ? 'Perishable' : 'Nonperishable'}</Text>
    <Text style={styles.body}>{selected.add_tax ? 'Tax enabled' : 'Tax disabled'} · Created {new Date(selected.created_at).toLocaleDateString()}</Text>
    {selected.tags?.length ? <Text style={styles.body}>Tags · {selected.tags.join(', ')}</Text> : null}
    {selected.manufacture_date ? <Text style={styles.body}>Manufactured {selected.manufacture_date}</Text> : null}
    {selected.expiry_date ? <Text style={styles.body}>Expires {selected.expiry_date}</Text> : null}
    {selected.return_refund_policy ? <Text style={styles.body}>{selected.return_refund_policy}</Text> : null}
    {([
      ['Nutrition', selected.nutrition_content], ['Health benefits', selected.health_benefits], ['Suggested combinations', selected.suggested_combos],
    ] as const).map(([title, entries]) => entries?.length ? <View key={title}>
      <Text style={styles.label}>{title}</Text><Text style={styles.body}>{entries.join('\n')}</Text>
    </View> : null)}
    {selected.cooked_images?.length ? <Text style={styles.label}>Cooked product images</Text> : null}
    {selected.cooked_images?.map((uri, index) => <Image key={uri + index} source={{ uri }} style={styles.image} resizeMode="contain" />)}
    <Text style={styles.label}>Search preview</Text>
    <Text style={styles.link}>{selected.seo_title || selected.name}</Text>
    <Text style={styles.body}>{selected.seo_description || selected.description}</Text>
    <Button title="Edit product" disabled={deleting} action={() => { setEditing(true); scrollToTop(); }} />
    <Button title="Delete product" secondary disabled={deleting} action={() => Alert.alert('Delete product?', selected.name, [
      { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void remove(selected) },
    ])} />
    {error ? <Text style={styles.error}>{error}</Text> : null}
    <Button title="Back to products" secondary disabled={deleting} action={close} />
  </View>;
  }
  return <>
    {data ? <View style={styles.card}>
      <Text style={styles.label}>Store location</Text>
      <Text style={styles.body}>{data.location.profile?.update_requested ? 'Your location change request is pending.'
        : ready ? 'Verified. View your store pin or request a change.' : 'Verify your store location to add products.'}</Text>
      <Button title="Manage store location" secondary action={openLocation} />
    </View> : null}
    <Button title="Add product" disabled={!ready} action={() => { setSelected(null); setEditing(true); scrollToTop(); }} />
    <Field accessibilityLabel="Search products" placeholder="Search products" value={search} onChangeText={(value) => { setSearch(value); setPage(0); }} />
    <View style={styles.row}>{rows.map((name) => <Button key={name} title={name} secondary={filter !== name}
      action={() => { setFilter(name); setPage(0); }} />)}</View>
    {notice ? <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text> : null}
    {list.error ? <Text style={styles.error}>{list.error}</Text> : null}
    {!data && !list.error ? <Text style={styles.body}>Loading products…</Text> : null}
    {data?.products.map((product) => <View key={product.id} style={styles.card}>
      <View style={styles.row}>
        {product.image_url ? <Image source={{ uri: product.image_url }} style={{ width: 58, height: 58, borderRadius: 9 }} /> : null}
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>{product.name}</Text>
          <Text style={styles.body}>{statusText(product.status)} · {money(product.price)} · {product.stock_level} in stock</Text>
          {!(product.stock_level > 0) ? <Text style={styles.error}>Out of stock</Text> : null}
        </View>
      </View>
      <Button title="View product" secondary action={() => { setSelected(product); setError(''); scrollToTop(); }} />
    </View>)}
    {data && !data.products.length ? <Text style={styles.body}>No products in this view.</Text> : null}
    <View style={styles.row}>
      {page > 0 ? <Button title="Previous page" secondary action={() => { setPage(page - 1); scrollToTop(); }} /> : null}
      {(page + 1) * 20 < (data?.count ?? 0) ? <Button title="Next page" secondary action={() => { setPage(page + 1); scrollToTop(); }} /> : null}
    </View>
    <Button title="Refresh products" secondary disabled={list.loading} action={list.retry} />
  </>;
}

function MerchantProductForm({ initial, storeState, onClose, onSave }: {
  initial: CatalogProduct | null; storeState: string; onClose: () => void; onSave: (id: string) => void;
}) {
  const [values, setValues] = useState(() => Object.fromEntries(textFields.map(([key]) => {
    const value = initial?.[key];
    if (key === 'stock_level') return [key, initial ? String(value ?? 0) : ''];
    if (key === 'price' || key === 'discount_price') return [key, typeof value === 'number' ? String(value / 100) : ''];
    return [key, Array.isArray(value) ? value.join(key === 'tags' ? ', ' : '\n') : value ?? ''];
  })) as Record<TextKey, string>);
  const [state, setState] = useState(initial?.state || storeState);
  const [category, setCategory] = useState(initial?.category || '');
  const [picker, setPicker] = useState<'category' | 'state' | null>(null);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<typeof formSections[number]>('Listing');
  const [salesType, setSalesType] = useState(initial?.sales_type || 'retail');
  const [images, setImages] = useState(initial?.images?.length ? initial.images : initial?.image_url ? [initial.image_url] : []);
  const [cooked, setCooked] = useState(initial?.cooked_images ?? []);
  const [options, setOptions] = useState<Option[]>(initial?.has_options ? initial.options ?? [] : []);
  const [hasOptions, setHasOptions] = useState(Boolean(initial?.has_options));
  const [tax, setTax] = useState(Boolean(initial?.add_tax));
  const [perishable, setPerishable] = useState(Boolean(initial?.is_perishable));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [checked, setChecked] = useState(false);
  const [focusIssue, setFocusIssue] = useState<{ field: ProductIssueField } | null>(null);
  const [photoNotice, setPhotoNotice] = useState({ product: '', cooked: '' });
  const [preview, setPreview] = useState<string | null>(null);
  const lock = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const anchors = useRef<Partial<Record<ProductIssueField, ComponentRef<typeof View> | null>>>({});
  const cachedPhotos = useRef(new Set<string>()).current;
  const uploadedPhotos = useRef(new Map<string, string>()).current;
  const { issues, price, stock, sale, manufacture, expiry, productOptions, optionIssues } = checkProductDraft({
    values, state, category, photoCount: images.length, hasOptions, options,
  });
  const issueList = Object.entries(issues) as [ProductIssueField, string][];

  function closeForm() {
    for (const uri of cachedPhotos) removeCachedPhoto(uri);
    onClose();
  }

  useEffect(() => {
    if (!focusIssue) return;
    const frame = requestAnimationFrame(() => {
      const content = scroll.current?.getInnerViewRef();
      if (!content) return;
      anchors.current[focusIssue.field]?.measureLayout(content, (_x, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusIssue]);

  async function task(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (error) { setError(message(error)); }
    finally { lock.current = false; setBusy(false); setProgress(''); }
  }
  function pick(group: 'product' | 'cooked', count: number, set: typeof setImages) {
    void task(async () => {
      try {
        const result = await pickProductPhotos(productPhotoLimit - count);
        result.photos.forEach((uri) => cachedPhotos.add(uri));
        set((current) => [...current, ...result.photos]);
        setPhotoNotice((current) => ({ ...current, [group]: result.skipped
          ? 'Some photos could not be added. Choose up to 8 photos, each under 30 MB.' : '' }));
      } catch (error) {
        setPhotoNotice((current) => ({ ...current, [group]: message(error) }));
      }
    });
  }

  function goToIssue(field: ProductIssueField) {
    Keyboard.dismiss();
    setChecked(true);
    setSection(optionIssueFields.has(field) ? 'Options' : 'Listing');
    setFocusIssue({ field });
  }

  async function uploadPhotos() {
    const all = [...images, ...cooked];
    const pending = all.filter((uri) => cachedPhotos.has(uri) && !uploadedPhotos.has(uri));
    let completed = 0;
    if (pending.length) setProgress(`Uploading photos · ${completed} of ${pending.length}`);
    for (let index = 0; index < pending.length; index += 2) {
      const batch = pending.slice(index, index + 2);
      const results = await Promise.allSettled(batch.map(async (uri) => {
        uploadedPhotos.set(uri, await uploadProductPhoto(uri));
        setProgress(`Uploading photos · ${++completed} of ${pending.length}`);
      }));
      const failure = results.findIndex((result) => result.status === 'rejected');
      const rejected = results[failure];
      if (rejected?.status === 'rejected') {
        const uri = batch[failure];
        const index = images.indexOf(uri);
        const label = index === -1 ? 'cooked photo ' + (cooked.indexOf(uri) + 1) : 'product photo ' + (index + 1);
        throw new Error(`Couldn't upload ${label}. ${message(rejected.reason)}`);
      }
    }
    return { productUrls: images.map((uri) => uploadedPhotos.get(uri) ?? uri), cookedUrls: cooked.map((uri) => uploadedPhotos.get(uri) ?? uri) };
  }

  function save() {
    if (issueList.length) {
      goToIssue(issueList[0][0]);
      return;
    }
    void task(async () => {
      const { productUrls, cookedUrls } = await uploadPhotos();
      setProgress('Submitting listing for review…');
      const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const result = await merchantRequest<{ productId?: string }>({ action: 'save-product', id: initial?.id, product: {
        ...values, name: values.name.trim(), description: values.description.trim(), price, discount_price: sale,
        stock_level: stock, category, state, sales_type: salesType, manufacture_date: manufacture, expiry_date: expiry,
        images: productUrls, image_url: productUrls[0], cooked_images: cookedUrls.length ? cookedUrls : null, add_tax: tax, is_perishable: perishable,
        has_options: Boolean(productOptions.length), options: productOptions, tags: values.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
        nutrition_content: lines(values.nutrition_content), health_benefits: lines(values.health_benefits), suggested_combos: lines(values.suggested_combos),
      } });
      const id = result.productId ?? initial?.id;
      if (!id) throw new Error('The server did not confirm the listing. Check Pending products before trying again.');
      for (const uri of cachedPhotos) removeCachedPhoto(uri);
      onSave(id);
    });
  }

  function goTo(next: typeof section) {
    Keyboard.dismiss();
    setError('');
    setFocusIssue(null);
    setSection(next);
    if (next === 'Review') setChecked(true);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function anchor(field: ProductIssueField) {
    return (view: ComponentRef<typeof View> | null) => { anchors.current[field] = view; };
  }

  function issue(field: ProductIssueField) {
    return checked && issues[field] ? <Text accessibilityLiveRegion="polite" style={styles.error}>{issues[field]}</Text> : null;
  }

  function field(key: TextKey, hint?: string) {
    const title = textFields.find(([name]) => name === key)![1];
    return <View ref={anchor(key as ProductIssueField)} collapsable={false} style={form.fieldGroup}>
      <Text style={styles.label}>{title}</Text>
      {hint ? <Text style={styles.body}>{hint}</Text> : null}
      <Field accessibilityLabel={title} value={values[key]} editable={!busy}
        onChangeText={(value) => setValues((current) => ({ ...current, [key]: value }))}
        keyboardType={key === 'stock_level' ? 'number-pad' : key.includes('price') ? 'decimal-pad' : 'default'}
        multiline={['description', 'return_refund_policy', 'nutrition_content', 'health_benefits', 'suggested_combos', 'seo_description'].includes(key)} />
      {issue(key as ProductIssueField)}
    </View>;
  }

  function photos(title: string, urls: string[], set: typeof setImages, isMain = false) {
    const group = isMain ? 'product' : 'cooked';
    return <View ref={isMain ? anchor('photos') : undefined} collapsable={false} style={styles.card}>
      <View style={form.sectionHeader}>
        <Text accessibilityRole="header" style={styles.label}>{title}</Text>
        <Text style={styles.body}>{urls.length} / {productPhotoLimit}</Text>
      </View>
      <Text style={styles.body}>{isMain ? 'On Android, press and hold a photo to select several. You can also add photos one at a time.' : 'Show a finished meal or serving suggestion.'}</Text>
      {urls.length > 0 ? <View style={form.photoGrid}>
        {urls.map((uri, index) => <View key={uri + index} style={form.photoTile}>
          <Pressable onPress={() => setPreview(uri)} accessibilityRole="button" accessibilityLabel={`Preview ${group} photo ${index + 1}`}>
            <Image source={{ uri }} style={form.thumbnail} resizeMode="cover" />
          </Pressable>
          {isMain && index === 0 ? <Text style={form.mainPhoto}>Main photo</Text> : null}
          {isMain && index > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={`Make photo ${index + 1} the main photo`}
            disabled={busy} onPress={() => set((current) => [current[index], ...current.filter((_, i) => i !== index)])}>
            <Text style={styles.link}>Make main</Text>
          </Pressable> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${group} photo ${index + 1}`} disabled={busy}
            onPress={() => {
              set((current) => current.filter((_, i) => i !== index));
              if (cachedPhotos.delete(uri)) removeCachedPhoto(uri);
              uploadedPhotos.delete(uri);
            }}><Text style={styles.error}>Remove</Text></Pressable>
        </View>)}
      </View> : null}
      {photoNotice[group] ? <Text accessibilityRole="alert" style={styles.error}>{photoNotice[group]}</Text> : null}
      {isMain ? issue('photos') : null}
      <Button title={urls.length ? 'Add more photos' : isMain ? 'Choose product photos' : 'Choose cooked photos'} secondary
        disabled={busy || urls.length >= productPhotoLimit} action={() => pick(group, urls.length, set)} />
    </View>;
  }

  function showPicker(next: NonNullable<typeof picker>) {
    setQuery('');
    setPicker(next);
  }

  function toggle(title: string, value: boolean, change: (enabled: boolean) => void) {
    return <Pressable accessibilityRole="switch" accessibilityLabel={title}
      accessibilityState={{ checked: value, disabled: busy }} disabled={busy} onPress={() => change(!value)}
      style={({ pressed }) => [form.toggle, (pressed || busy) && styles.dim]}>
      <Text style={[styles.label, form.toggleLabel]}>{title}</Text>
      <View style={[form.toggleTrack, value && form.toggleTrackOn]}>
        <View style={form.toggleThumb} />
      </View>
    </Pressable>;
  }

  function dateField(key: 'manufacture_date' | 'expiry_date', title: string) {
    const value = values[key];
    return <View ref={anchor(key)} collapsable={false} style={form.fieldGroup}>
      <Text style={styles.label}>{title}</Text>
      <Field accessibilityLabel={title} accessibilityHint="Optional. Enter four digits for the year, two for the month, and two for the day."
        placeholder="YYYY-MM-DD" keyboardType="number-pad" value={value} editable={!busy}
        onChangeText={(text) => setValues((current) => ({ ...current, [key]: formatProductDate(text) }))} />
      {checked || value.length === 10
        ? issues[key] && <Text accessibilityLiveRegion="polite" style={styles.error}>{issues[key]}</Text> : null}
    </View>;
  }

  const search = query.trim().toLowerCase();
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) closeForm(); }}>
    <SafeAreaView style={form.screen}>
      <View style={form.toolbar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to products" hitSlop={8} disabled={busy} onPress={closeForm}>
          <Text style={styles.link}>‹ Products</Text>
        </Pressable>
        <Text accessibilityRole="header" style={form.heading}>{initial ? 'Edit product' : 'Add product'}</Text>
      </View>
        <View accessibilityRole="tablist" style={form.tabs}>
          {formSections.map((item) => <Pressable key={item} accessibilityRole="tab"
            accessibilityState={{ selected: item === section, disabled: busy }} disabled={busy} onPress={() => goTo(item)}
            style={[form.tab, item === section && form.activeTab]}>
            <Text style={item === section ? styles.link : styles.label}>{item}</Text>
          </Pressable>)}
        </View>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>

        {section === 'Listing' ? <>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.label}>Product information</Text>
            {field('name')}
            {field('description', 'Include the variety, pack size, or what comes in the order.')}
            <Text style={styles.label}>Sales type</Text>
            <View style={styles.row}>{(['retail', 'wholesale'] as const).map((type) => <Button key={type}
              title={type === 'retail' ? 'Retail' : 'Wholesale'} secondary={salesType !== type}
              disabled={busy} action={() => setSalesType(type)} />)}</View>
            <View ref={anchor('category')} collapsable={false} style={form.fieldGroup}>
              <Button title={category ? 'Category · ' + statusText(category) : 'Choose category'} secondary disabled={busy} action={() => showPicker('category')} />
              {issue('category')}
            </View>
            <View ref={anchor('state')} collapsable={false} style={form.fieldGroup}>
              <Button title={state ? 'State · ' + state : 'Choose state'} secondary disabled={busy} action={() => showPicker('state')} />
              {issue('state')}
            </View>
          </View>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.label}>Pricing and stock</Text>
            {field('price', 'Enter what you charge before platform fees.')}
            {field('stock_level', 'Enter whole units. Zero marks the listing out of stock.')}
          </View>
          {photos('Product photos', images, setImages, true)}
        </> : null}

        {section === 'Options' ? <>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.label}>Pricing, variants and shipping</Text>
            {field('discount_price', 'Optional. Enter a price below the base price.')}
            {toggle('Add tax', tax, setTax)}
            <View ref={anchor('options')} collapsable={false}>
              {toggle('This product has multiple options', hasOptions, setHasOptions)}
              {issue('options')}
            </View>
            {hasOptions ? <>
              {options.map((option, index) => <View key={index} style={styles.card}>
                <Text style={styles.label}>Option {index + 1}</Text>
                <View style={styles.row}>{optionTypes.map((type) => <Button key={type} title={type}
                  secondary={option.type !== type} disabled={busy}
                  action={() => setOptions((current) => current.map((item, i) => i === index ? { ...item, type } : item))} />)}</View>
                <Field accessibilityLabel={'Option ' + (index + 1) + ' name'} placeholder="Option name" value={option.type} editable={!busy}
                  onChangeText={(type) => setOptions((current) => current.map((item, i) => i === index ? { ...item, type } : item))} />
                <Field accessibilityLabel={'Option ' + (index + 1) + ' values'} placeholder="e.g. Small, Medium, Large" value={option.values.join(',')} editable={!busy}
                  onChangeText={(values) => setOptions((current) => current.map((item, i) => i === index ? { ...item, values: values.split(',') } : item))} />
                {checked && optionIssues[index] ? <Text style={styles.error}>{optionIssues[index]}</Text> : null}
                <Button title="Remove option" secondary disabled={busy} action={() => setOptions((current) => current.filter((_, i) => i !== index))} />
              </View>)}
              <Button title="Add option" secondary disabled={busy} action={() => setOptions((current) => [...current, { type: 'Size', values: [] }])} />
            </> : null}
            {field('weight', 'Optional. Include the unit, for example 1 kg.')}
            {toggle('Perishable item', perishable, setPerishable)}
          </View>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.label}>Customer-facing content</Text>
            {field('nutrition_content')}
            {field('health_benefits')}
            <Text style={styles.body}>Optional dates. Enter eight digits, for example 20261208, and the dashes will appear automatically.</Text>
            {dateField('manufacture_date', 'Manufacture date')}
            {dateField('expiry_date', 'Expiry date')}
            {field('suggested_combos')}
            {field('return_refund_policy')}
          </View>
          {photos('Cooked photos · Optional', cooked, setCooked)}
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.label}>Tags and search listing</Text>
            {field('tags')}
            {field('seo_title', 'Leave blank to use the product name.')}
            {field('seo_description', 'Leave blank to use the product description.')}
            <View style={form.preview}>
              <Text style={styles.body}>Search preview</Text>
              <Text style={styles.link}>{values.seo_title.trim() || values.name.trim() || 'Product name'}</Text>
              <Text style={styles.body}>{values.seo_description.trim() || values.description.trim() || 'Product description'}</Text>
            </View>
          </View>
        </> : null}

        {section === 'Review' ? <>
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.label}>{issueList.length ? 'Fix these before submitting' : 'Ready for review'}</Text>
            {issueList.length ? issueList.map(([field, description]) =>
              <Pressable key={field} accessibilityRole="button" onPress={() => goToIssue(field)} style={form.issueLink}>
                <Text style={[styles.error, form.toggleLabel]}>{description}</Text>
                <Text style={styles.link}>Fix ›</Text>
              </Pressable>) : <Text style={styles.body}>Your product will appear in the store after approval.</Text>}
          </View>
          {images.length > 0 && <Image source={{ uri: images[0] }} style={styles.image} resizeMode="contain" accessibilityLabel="Main product photo" />}
          <View style={styles.card}>
            <Text style={styles.label}>{values.name.trim() || 'Product name'}</Text>
            <Text style={styles.body}>{values.description.trim()}</Text>
            <Text style={styles.body}>{issues.price ? 'Price needed' : money(Math.round(price * 100))} · {issues.stock_level ? 'Stock needed' : stock + ' in stock'} · {salesType}</Text>
            <Text style={styles.body}>{[category && statusText(category), state, images.length + ' product photos'].filter(Boolean).join(' · ')}</Text>
          </View>
        </> : null}
      </ScrollView>
      <View style={form.footer}>
        {progress ? <Text accessibilityLiveRegion="polite" style={styles.body}>{progress}</Text> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Button title={section !== 'Review' ? 'Review listing' : busy ? 'Submitting…' : issueList.length ? 'Fix first issue' : 'Submit for review'}
          disabled={busy} action={section === 'Review' ? save : () => goTo('Review')} />
      </View>

    <Modal visible={preview !== null} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
      <SafeAreaView style={form.photoPreview}>
        <Button title="Close preview" secondary action={() => setPreview(null)} />
        {preview ? <Image source={{ uri: preview }} style={form.fullPhoto} resizeMode="contain" accessibilityLabel="Selected photo preview" /> : null}
      </SafeAreaView>
    </Modal>
    <Modal visible={picker !== null} transparent animationType="slide" onRequestClose={() => setPicker(null)}>
      <View style={form.overlay}>
        <View accessibilityViewIsModal style={form.sheet}>
          <Text accessibilityRole="header" style={styles.heading}>{picker === 'state' ? 'Choose state' : 'Choose category'}</Text>
          <Field accessibilityLabel={picker === 'state' ? 'Search states' : 'Search categories'}
            placeholder={picker === 'state' ? 'Search states' : 'Search categories or products'} value={query} onChangeText={setQuery} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={form.choices}>
            {picker === 'state'
              ? NIGERIAN_STATES.filter((item) => item.toLowerCase().includes(search)).map((item) =>
                <Button key={item} title={item} secondary={item !== state} action={() => { setState(item); setPicker(null); }} />)
              : PRODUCT_CATEGORIES.map((group) => {
                const items = group.items.filter((item) => [group.name, item.name, ...item.examples]
                  .some((label) => label.toLowerCase().includes(search)));
                return items.length ? <View key={group.name} style={form.choices}>
                  <Text style={styles.label}>{group.name}</Text>
                  {items.map((item) => <Pressable key={item.name} accessibilityRole="button" style={styles.card}
                    onPress={() => { setCategory(getDbCategory(item.name)); setPicker(null); }}>
                    <Text style={styles.label}>{item.name}</Text>
                    <Text style={styles.body}>{item.examples.join(', ')}</Text>
                  </Pressable>)}
                </View> : null;
              })}
          </ScrollView>
          <Button title="Close" secondary action={() => setPicker(null)} />
        </View>
      </View>
    </Modal>
    </SafeAreaView>
  </Modal>;
}

function formatProductDate(value: string) {
  const digits = value.replace(/[^0-9]/g, '').slice(0, 8);
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].filter(Boolean).join('-');
}

const form = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'white' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, minHeight: 52 },
  heading: { color: '#251d40', fontSize: 22, fontWeight: '800', flexShrink: 1 },
  tabs: { flexDirection: 'row', backgroundColor: '#f2edf5', borderRadius: 14, padding: 4, marginHorizontal: 16 },
  tab: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  activeTab: { backgroundColor: '#ffe8d4' },
  fieldGroup: { gap: 6, marginTop: 6 },
  toggle: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12 },
  toggleLabel: { flex: 1 },
  toggleTrack: { width: 48, height: 28, padding: 3, borderRadius: 14, backgroundColor: '#665d70', justifyContent: 'center' },
  toggleTrackOn: { alignItems: 'flex-end', backgroundColor: '#a64b0b' },
  toggleThumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' },
  preview: { padding: 14, backgroundColor: '#f8f4fa', borderRadius: 12, gap: 6 },
  footer: { borderTopColor: '#ebdecd', borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  issueLink: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 10, minHeight: 44 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  photoTile: { width: '46%', maxWidth: 190, gap: 5, paddingBottom: 8 },
  thumbnail: { width: '100%', aspectRatio: 1, borderRadius: 10, backgroundColor: '#f2edf5' },
  mainPhoto: { color: '#226040', fontWeight: '700' },
  photoPreview: { flex: 1, backgroundColor: '#211933f5', padding: 20, paddingBottom: 36 },
  fullPhoto: { width: '100%', flex: 1 },
  overlay: { flex: 1, backgroundColor: '#21193380', justifyContent: 'flex-end' },
  sheet: { height: '78%', backgroundColor: 'white', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 12 },
  choices: { gap: 8, paddingBottom: 8 },
});

export function MerchantLocation({ userId }: { userId: string }) {
  const load = useCallback(() => loadLocation(userId), [userId]);
  const result = usePublicData(load, null);
  return result.data ? <MerchantLocationForm data={result.data} refresh={result.retry} />
    : <><Text style={result.error ? styles.error : styles.body}>{result.error || 'Loading store location…'}</Text>
      {result.error ? <Button title="Retry store location" action={result.retry} /> : null}</>;
}

const addressFields = [['state', 'State'], ['city', 'City'], ['street_address', 'Street address'],
  ['house_number', 'House number'], ['zip_code', 'Postal code']] as const;
function MerchantLocationForm({ data, refresh }: { data: Awaited<ReturnType<typeof loadLocation>>; refresh: () => void }) {
  const [address, setAddress] = useState({ state: data.profile?.state ?? '', city: '', street_address: data.profile?.street_address ?? '',
    house_number: data.profile?.house_number ?? '', zip_code: data.profile?.zip_code ?? '' });
  const [fix, setFix] = useState<Location.LocationObject | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (error) { setError(message(error)); }
    finally { lock.current = false; setBusy(false); }
  }
  const locked = Boolean(data.profile?.location_locked && (data.profile.location || data.store?.location));
  return <View style={styles.card}>
    <Text style={styles.label}>{data.store?.store_name || 'Store location'}</Text>
    {data.store?.business_address || data.profile?.address ? <Text style={styles.body}>{data.store?.business_address || data.profile?.address}</Text> : null}
    {locked ? <>
      <Text style={styles.body}>{data.profile?.update_requested ? 'Your location update request is pending review.' : 'Your store location is verified.'}</Text>
      <Button title="Request location edit" secondary disabled={busy || Boolean(data.profile?.update_requested)} action={() => void run(async () => {
        await merchantRequest({ action: 'request-location-update' }); setNotice('Request sent for review.'); refresh();
      })} />
    </> : <>
      {addressFields.map(([key, title]) => <View key={key} style={{ gap: 5 }}>
        <Text style={styles.body}>{title}</Text>
        <Field accessibilityLabel={title} value={address[key]} maxLength={250} editable={!busy}
          onChangeText={(value) => setAddress((current) => ({ ...current, [key]: value }))} />
      </View>)}
      <Button title={fix ? 'Capture GPS again' : 'Capture GPS location'} secondary disabled={busy} action={() => void run(async () => {
        setFix(null);
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) throw new Error('Allow location access to capture your store pin.');
        setFix(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
      })} />
      {fix ? <Text style={styles.body}>GPS captured{fix.coords.accuracy == null ? '' : ' · accuracy ±' + Math.ceil(fix.coords.accuracy) + ' metres'}.</Text> : null}
      <Button title="Confirm store location" disabled={busy || !fix} action={() => void run(async () => {
        if (!fix || Date.now() - fix.timestamp > 120000) throw new Error('Capture a fresh GPS location.');
        await merchantRequest({ action: 'verify-location', ...address, latitude: fix.coords.latitude, longitude: fix.coords.longitude });
        setFix(null); setNotice('Store location verified.'); refresh();
      })} />
    </>}
    {notice ? <Text style={styles.body} accessibilityLiveRegion="polite">{notice}</Text> : null}
    {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
  </View>;
}

type Affiliate = { success?: boolean; error?: string; referral_code?: string; commission_bps?: number;
  stats?: { total_referrals?: number; total_earnings_kobo?: number; month_earnings_kobo?: number };
  referrals?: { id: string; full_name: string | null; total_earned_kobo: number; reward_events: number }[];
  history?: { id: string; commission_amount_kobo: number; source_kind: string; created_at: string; referred_user_name: string | null }[] };

const rewardSources: Record<string, string> = {
  merchant_payout: 'Merchant payout',
  agent_commission: 'Agent commission',
  rider_earnings: 'Rider earnings',
};

export function MerchantReferrals({ onCancel }: { onCancel?: () => void }) {
  return <DeviceAccessGate label="Affiliate" onCancel={onCancel}><ReferralDetails /></DeviceAccessGate>;
}

function ReferralDetails() {
  const [tab, setTab] = useState<'Referrals' | 'Rewards'>('Referrals');
  const [visible, setVisible] = useState(8);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const load = useCallback(async () => {
    const data = merchantResult(await backend().rpc('get_my_referral_overview')) as Affiliate | null;
    if (data?.success === false) throw new Error(data.error || 'Affiliate link unavailable.');
    return data;
  }, []);
  const { data, loading, error, retry } = usePublicData(load, null);
  const code = data?.referral_code;
  const url = code ? `${site}/register?ref=${encodeURIComponent(code)}` : '';
  const referrals = data?.referrals ?? [];
  const history = data?.history ?? [];
  const count = tab === 'Referrals' ? referrals.length : history.length;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 4500);
    return () => clearTimeout(timer);
  }, [copied, url]);

  async function share() {
    if (sharing || !url) return;
    setSharing(true);
    try { await Share.share({ message: url }); }
    catch { Alert.alert('Could not open sharing', 'Copy the link and paste it into the app you want to use.'); }
    finally { setSharing(false); }
  }
  function copy() {
    try { Clipboard.setString(url); setCopied(true); }
    catch { Alert.alert('Could not copy the link', 'Press and hold the link to select and copy it.'); }
  }

  return <>
    {loading && !data ? <View style={styles.card}><Text accessibilityLiveRegion="polite" style={styles.body}>Loading affiliate details…</Text></View> : null}
    {error ? <View style={styles.card}>
      <Text accessibilityRole="alert" style={styles.error}>Affiliate details couldn’t load. {error}</Text>
      <Button title="Retry affiliate details" secondary disabled={loading} action={retry} />
    </View> : null}
    {url ? <>
      <View style={affiliate.invite}>
        <View style={affiliate.inviteHeader}>
          <View style={affiliate.inviteIcon}><Ionicons name="person-add-outline" size={22} color="#ffca9f" /></View>
          <Text accessibilityRole="header" style={affiliate.inviteTitle}>Invite someone to RSS Foods</Text>
        </View>
        <Text style={affiliate.intro}>Share your link. When someone signs up through it and earns a qualifying payout or commission, your reward is credited to your wallet.</Text>
        <View style={affiliate.linkPanel}>
          <Text style={affiliate.muted}>Your referral link</Text>
          <Text selectable style={affiliate.url}>{url}</Text>
        </View>
        <View style={affiliate.inviteActions}>
          <View style={affiliate.inviteAction}><Button title="Share link" disabled={sharing} action={() => void share()} /></View>
          <Pressable accessibilityRole="button" onPress={copy} style={[affiliate.inviteAction, affiliate.copyButton]}>
            <Ionicons name={copied ? 'checkmark-circle-outline' : 'copy-outline'} size={19} color="#ffca9f" />
            <Text accessibilityLiveRegion="polite" style={affiliate.copyLabel}>{copied ? 'Link copied' : 'Copy link'}</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.label}>Your earnings</Text>
        <Text style={affiliate.total}>{money(data?.stats?.total_earnings_kobo ?? 0)}</Text>
        <Text style={affiliate.muted}>Total referral earnings</Text>
        <View style={affiliate.stats}>
          <View style={affiliate.stat}><Text style={affiliate.statValue}>{money(data?.stats?.month_earnings_kobo ?? 0)}</Text>
            <Text style={affiliate.muted}>This month</Text></View>
          <View style={affiliate.stat}><Text style={affiliate.statValue}>{data?.stats?.total_referrals ?? referrals.length}</Text>
            <Text style={affiliate.muted}>Sign-ups</Text></View>
          <View style={affiliate.stat}><Text style={affiliate.statValue}>{data?.commission_bps == null ? '—' : (data.commission_bps / 100) + '%'}</Text>
            <Text style={affiliate.muted}>Reward rate</Text></View>
        </View>
      </View>
      <View style={affiliate.sectionHeader}>
        <Text accessibilityRole="header" style={styles.label}>Affiliate activity</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh affiliate activity" disabled={loading}
          onPress={retry} style={affiliate.refresh}><Ionicons name="refresh-outline" size={22} color="#853d0e" /></Pressable>
      </View>
      <View accessibilityRole="tablist" style={affiliate.tabs}>
        {(['Referrals', 'Rewards'] as const).map((name) => <Pressable key={name} accessibilityRole="tab"
          accessibilityState={{ selected: tab === name }} onPress={() => { setTab(name); setVisible(8); }}
          style={[affiliate.tab, tab === name && affiliate.selected]}>
          <Text style={styles.link}>{name}</Text>
        </Pressable>)}
      </View>
      {count === 0 ? <View style={styles.card}>
        <Text style={styles.label}>{tab === 'Referrals' ? 'No sign-ups yet' : 'No rewards yet'}</Text>
        <Text style={styles.body}>{tab === 'Referrals' ? 'When someone signs up through your link, they’ll appear here.'
          : 'Rewards appear here after qualifying earnings are credited to your wallet.'}</Text>
        {tab === 'Referrals' ? <Button title="Share your link" secondary disabled={sharing} action={() => void share()} /> : null}
      </View> : <View style={styles.card}>
        {tab === 'Referrals' ? referrals.slice(0, visible).map((item) => <View key={item.id} style={affiliate.activityRow}>
          <View style={affiliate.avatar}><Ionicons name="person-outline" size={18} color="#853d0e" /></View>
          <View style={affiliate.activityText}>
            <Text style={styles.label}>{item.full_name || 'Referred user'}</Text>
            <Text style={affiliate.muted}>{item.reward_events ? item.reward_events + (item.reward_events === 1 ? ' reward' : ' rewards') : 'Signed up'}</Text>
          </View>
          <Text style={affiliate.statValue}>{money(item.total_earned_kobo)}</Text>
        </View>) : history.slice(0, visible).map((item) => <View key={item.id} style={affiliate.activityRow}>
          <View style={affiliate.avatar}><Ionicons name="wallet-outline" size={18} color="#853d0e" /></View>
          <View style={affiliate.activityText}>
            <Text style={styles.label}>{item.referred_user_name || 'Referral reward'}</Text>
            <Text style={affiliate.muted}>{rewardSources[item.source_kind] ?? 'Referral payout'} · {new Date(item.created_at).toLocaleDateString()}</Text>
          </View>
          <Text style={affiliate.credit}>{money(item.commission_amount_kobo)}</Text>
        </View>)}
        {count > visible ? <Button title={tab === 'Referrals' ? 'Show more referrals' : 'Show more rewards'} secondary
          action={() => setVisible((previous) => previous + 8)} /> : null}
      </View>}
    </> : !loading && !error ? <View style={styles.card}>
      <Text style={styles.label}>Affiliate link unavailable</Text>
      <Text style={styles.body}>Refresh to check whether your link is ready.</Text>
      <Button title="Refresh affiliate details" secondary action={retry} />
    </View> : null}
  </>;
}

const affiliate = StyleSheet.create({
  invite: { backgroundColor: '#282045', borderRadius: 19, padding: 16, gap: 10 },
  inviteHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inviteIcon: { alignSelf: 'flex-start', backgroundColor: '#40365e', padding: 10, borderRadius: 13 },
  inviteTitle: { color: 'white', fontSize: 23, fontWeight: '800', flex: 1 },
  intro: { color: '#f1e8f5', fontSize: 15, lineHeight: 21 },
  linkPanel: { backgroundColor: '#f9f4fa', borderRadius: 12, padding: 11, gap: 3 },
  url: { color: '#382745', fontSize: 14, fontWeight: '600' },
  inviteActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inviteAction: { flexGrow: 1, flexBasis: '45%', minWidth: 117 },
  copyButton: { minHeight: 44, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#766688', borderRadius: 12 },
  copyLabel: { color: '#ffca9f', fontSize: 15, fontWeight: '700' },
  total: { fontSize: 28, fontWeight: '800', color: '#282045', fontVariant: ['tabular-nums'] },
  muted: { color: '#645a70', fontSize: 13 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#ece5ef' },
  stat: { flexGrow: 1, minWidth: 72, gap: 4 },
  statValue: { color: '#282045', fontWeight: '800', fontSize: 15, fontVariant: ['tabular-nums'] },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  refresh: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', padding: 4, backgroundColor: '#f3eef7', borderRadius: 14 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  selected: { backgroundColor: '#ffe9d6' },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 7 },
  avatar: { backgroundColor: '#fff0e0', borderRadius: 18, width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  activityText: { flex: 1, gap: 3 },
  credit: { color: '#215d40', fontWeight: '800', fontSize: 15, fontVariant: ['tabular-nums'] },
});
