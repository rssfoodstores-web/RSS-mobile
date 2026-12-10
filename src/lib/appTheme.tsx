import * as SecureStore from 'expo-secure-store';
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';

type Mode = 'light' | 'dark';
const key = 'rss-theme-mode';
const palettes = {
  light: { background: '#fff', surface: '#fff', text: '#1a1a1a', border: '#e9e3dc', accent: '#963e09', muted: '#635449' },
  dark: { background: '#151219', surface: '#211c26', text: '#f5edf7', border: '#493e50', accent: '#ffb778', muted: '#c2b2c6' },
};
const Theme = createContext({ mode: 'light' as Mode, colors: palettes.light, setMode: (_mode: Mode) => {} });

export function AppThemeProvider({ children }: PropsWithChildren) {
  const [mode, display] = useState<Mode>('light');
  const changed = useRef(false);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const value = Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) : await SecureStore.getItemAsync(key);
        if (active && !changed.current && (value === 'dark' || value === 'light')) display(value);
      } catch {}
    }
    void restore();
    return () => { active = false; };
  }, []);

  function setMode(next: Mode) {
    changed.current = true;
    display(next);
    writes.current = writes.current.then(async () => {
      if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, next);
      else await SecureStore.setItemAsync(key, next);
    }).catch(() => {});
  }
  return <Theme.Provider value={{ mode, colors: palettes[mode], setMode }}>{children}</Theme.Provider>;
}

export function useAppTheme() {
  return useContext(Theme);
}
