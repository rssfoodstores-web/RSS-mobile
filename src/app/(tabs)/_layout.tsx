import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { useAppTheme } from '../../lib/appTheme';
import { useShop } from '../../lib/shop';

function icon(name: keyof typeof Ionicons.glyphMap) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={typeof color === 'number' ? undefined : color ?? undefined} size={size} />;
  };
}

export default function MainTabs() {
  const { lines, session } = useShop();
  const { colors } = useAppTheme();
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  return <Tabs backBehavior="initialRoute" safeAreaInsets={{ bottom: 0 }}
    screenOptions={{
      headerShown: false,
      sceneStyle: { backgroundColor: colors.background },
      tabBarActiveTintColor: colors.accent,
      tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
      tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      tabBarHideOnKeyboard: true,
    }}>
    <Tabs.Screen name="index" options={{ title: 'Shop', tabBarIcon: icon('storefront-outline') }} />
    <Tabs.Screen name="cart" options={{ title: 'Your cart', tabBarLabel: 'Cart', tabBarIcon: icon('basket-outline'),
      tabBarBadge: count > 0 ? count : undefined, tabBarBadgeStyle: { backgroundColor: '#963e09', color: 'white' } }} />
    <Tabs.Screen name="wishlist" options={{ title: 'Wishlist', tabBarIcon: icon('heart-outline') }} />
    <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('ellipsis-horizontal') }} />
    <Tabs.Screen name="account" options={{ title: 'My account', tabBarLabel: session ? 'Account' : 'Sign in', tabBarIcon: icon('person-circle-outline') }} />
  </Tabs>;
}
