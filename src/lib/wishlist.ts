import { useCallback, useEffect, useRef, useState } from 'react';
import { backend, message, type Product } from './backend';
import { readCart, writeCart } from './cartStorage';

const storageKey = 'rss-wishlist-v1';

function readGuest(): Product[] {
  try {
    const value = JSON.parse(readCart(storageKey) ?? '[]');
    return Array.isArray(value) ? value.filter((item) => typeof item?.id === 'string') : [];
  } catch {
    return [];
  }
}

export function useWishlistState(userId: string | undefined, authLoading: boolean) {
  const [items, setItems] = useState<Product[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const scope = userId ?? '';
  const ready = !authLoading && loadedFor === scope;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<string[]>([]);
  const pending = useRef(new Set<string>());
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (authLoading || pending.current.size) return;
    const current = ++generation.current;
    setLoadedFor(null);
    setError('');
    try {
      const guest = readGuest();
      if (!userId) {
        if (!guest.length) {
          if (current === generation.current) setItems([]);
          return;
        }
        const { data, error } = await backend().from('products')
          .select('id,name,price,image_url,stock_level,category,merchant_id').in('id', guest.map((item) => item.id));
        if (current !== generation.current) return;
        if (error) throw error;
        const refreshed = (data ?? []).map((item) => ({ ...item, total_count: 0 }));
        setItems(refreshed);
        writeCart(JSON.stringify(refreshed), storageKey);
        return;
      }
      const client = backend();
      if (guest.length) {
        const { error } = await client.from('wishlists').upsert(
          guest.map((product) => ({ user_id: userId, product_id: product.id })),
          { onConflict: 'user_id,product_id', ignoreDuplicates: true },
        );
        if (error) throw error;
        if (current !== generation.current) return;
        writeCart('[]', storageKey);
      }
      const { data, error } = await client.from('wishlists')
        .select('product_id,products(id,name,price,image_url,stock_level,category,merchant_id)').eq('user_id', userId);
      if (error) throw error;
      const products = (data ?? []).flatMap(({ products }) => {
        const rows = Array.isArray(products) ? products : products ? [products] : [];
        return rows.map((row) => ({ ...row, total_count: 0 })) as Product[];
      });
      if (current === generation.current) setItems(products);
    } catch {
      if (current === generation.current) setError('Wishlist could not be loaded. Try again.');
    } finally {
      if (current === generation.current) setLoadedFor(scope);
    }
  }, [authLoading, scope, userId]);

  const invalidate = useCallback(() => { generation.current++; }, []);

  useEffect(() => {
    let active = true;
    pending.current = new Set();
    void Promise.resolve().then(() => {
      if (!active) return;
      setItems([]);
      setSaving([]);
      void refresh();
    });
    return () => {
      active = false;
      invalidate();
    };
  }, [invalidate, refresh]);

  async function toggle(product: Product) {
    if (!ready || pending.current.has(product.id)) return;
    const requests = pending.current;
    requests.add(product.id);
    setSaving((current) => [...current, product.id]);
    const exists = items.some((item) => item.id === product.id);
    const update = (products: Product[], remove: boolean) => remove
      ? products.filter((item) => item.id !== product.id)
      : products.some((item) => item.id === product.id) ? products : [...products, product];
    setError('');
    try {
      if (!userId) {
        const next = update(readGuest(), exists);
        writeCart(JSON.stringify(next), storageKey);
        setItems(next);
        return;
      }
      setItems((current) => update(current, exists));
      const client = backend();
      const save = () => exists
        ? client.from('wishlists').delete().match({ user_id: userId, product_id: product.id })
        : client.from('wishlists').upsert({ user_id: userId, product_id: product.id }, {
          onConflict: 'user_id,product_id', ignoreDuplicates: true,
        });
      let result = await save();
      if (result.error && /fetch failed|network|socketexception/i.test(result.error.message)) result = await save();
      if (result.error) throw result.error;
    } catch (error) {
      if (__DEV__) console.warn('Wishlist request failed: ' + message(error));
      if (requests === pending.current) {
        if (userId) setItems((current) => update(current, !exists));
        setError('Could not update wishlist. Try again.');
      }
    } finally {
      requests.delete(product.id);
      if (requests === pending.current) setSaving((current) => current.filter((id) => id !== product.id));
    }
  }

  return { items: loadedFor === scope ? items : [], ready, error, saving, refresh, toggle };
}
