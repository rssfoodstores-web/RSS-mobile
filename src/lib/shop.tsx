import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { restoreCart, addProduct } from './cart';
import { writeCart } from './cartStorage';
import { useWishlistState } from './wishlist';
import { supabase, type Address, type Line, type Product } from './backend';

function useShopState() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [deliveryPicker, setDeliveryPicker] = useState<'shop' | 'cart' | null>(null);
  const [guestLocation, setGuestLocation] = useState<Address | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [initialCart] = useState(restoreCart);
  const [lines, setLines] = useState<Line[]>(initialCart.lines);
  const owner = useRef(initialCart.userId);
  const userId = session?.user.id ?? null;
  const wishlist = useWishlistState(userId ?? undefined, loading);

  useEffect(() => {
    if (loading) return;
    try {
      writeCart(JSON.stringify({ userId, lines }));
    } catch {
      // Keep the in-memory cart available if local storage is unavailable.
    }
  }, [loading, userId, lines]);

  function addToCart(product: Product, amount = 1) {
    setLines((current) => addProduct(current, product, amount));
  }
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const { data } = client.auth.onAuthStateChange((event, nextSession) => {
      const nextUserId = nextSession?.user.id ?? null;
      if (event === 'SIGNED_OUT' || (owner.current && owner.current !== nextUserId)) {
        setAddress(null);
        setLines([]);
      }
      owner.current = nextUserId;
      setSession(nextSession);
      setLoading(false);
    });
    if (AppState.currentState === 'active') void client.auth.startAutoRefresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    });
    return () => {
      data.subscription.unsubscribe();
      subscription.remove();
      void client.auth.stopAutoRefresh();
    };
  }, []);
  return { session, loading, address, setAddress, guestLocation, setGuestLocation, deliveryPicker, setDeliveryPicker, lines, setLines, addToCart, wishlist };
}

const Shop = createContext<ReturnType<typeof useShopState> | null>(null);

export function ShopProvider({ children }: PropsWithChildren) {
  const state = useShopState();
  return <Shop.Provider value={state}>{children}</Shop.Provider>;
}

export function useShop() {
  const shop = useContext(Shop);
  if (!shop) throw new Error('Shop provider is missing.');
  return shop;
}
