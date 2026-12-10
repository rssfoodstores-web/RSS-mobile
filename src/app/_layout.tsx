import { SafeAreaView } from '../lib/themedNative';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppThemeProvider, useAppTheme } from '../lib/appTheme';

import { DeliveryPicker } from '../lib/DeliveryPicker';
import { ShopProvider } from '../lib/shop';

export const unstable_settings = { initialRouteName: '(tabs)' };

export default function Layout() {
  return <AppThemeProvider><Navigation /></AppThemeProvider>;
}

function Navigation() {
  const { mode, colors } = useAppTheme();
  const base = mode === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, primary: colors.accent, background: colors.background,
      card: colors.surface, text: colors.text, border: colors.border } }}>
    <ShopProvider>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
        <Stack screenOptions={{ headerTintColor: colors.text, headerStyle: { backgroundColor: colors.surface },
          headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: colors.background } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="address" options={{ title: 'Delivery address' }} />
          <Stack.Screen name="orders" options={{ title: 'Your orders' }} />
          <Stack.Screen name="product" options={{ title: 'Product details' }} />
          <Stack.Screen name="products/[id]" options={{ title: 'Product details' }} />
          <Stack.Screen name="login" options={{ title: 'Sign in' }} />
          <Stack.Screen name="profile" options={{ title: 'Personal details' }} />
          <Stack.Screen name="wallet" options={{ title: 'Wallet & gift cards' }} />
          <Stack.Screen name="affiliate" options={{ title: 'Affiliate' }} />
          <Stack.Screen name="merchant-wallet" options={{ title: 'Merchant wallet' }} />
          <Stack.Screen name="role-wallet" options={{ title: 'Role wallet' }} />
          <Stack.Screen name="role-dashboard" options={{ title: 'Dashboard', headerBackVisible: false, gestureEnabled: false }} />
          <Stack.Screen name="about" options={{ title: 'About RSS Foods' }} />
          <Stack.Screen name="contact" options={{ title: 'Contact and support' }} />
          <Stack.Screen name="delivery-location" options={{ title: 'Delivery location' }} />
          <Stack.Screen name="faqs" options={{ title: 'FAQs' }} />
          <Stack.Screen name="forgot-password" options={{ title: 'Forgot password' }} />
          <Stack.Screen name="privacy" options={{ title: 'Privacy policy' }} />
          <Stack.Screen name="promotions/[id]" options={{ title: 'Promotion' }} />
          <Stack.Screen name="promotions/index" options={{ title: 'Promotions' }} />
          <Stack.Screen name="register" options={{ title: 'Create account' }} />
          <Stack.Screen name="register-role" options={{ title: 'Register for a role' }} />
          <Stack.Screen name="reset-password" options={{ title: 'Reset password' }} />
          <Stack.Screen name="retail/category/[category]" options={{ title: 'Retail category' }} />
          <Stack.Screen name="retail/index" options={{ title: 'RSS Retail' }} />
          <Stack.Screen name="terms" options={{ title: 'Terms and conditions' }} />
          <Stack.Screen name="wholesale/category/[category]" options={{ title: 'Wholesale category' }} />
          <Stack.Screen name="wholesale/index" options={{ title: 'RSS Wholesale' }} />
        </Stack>
        <DeliveryPicker />
      </SafeAreaView>
    </ShopProvider>
    </ThemeProvider>
  );
}
