import { View } from './themedNative';
import LottieView from 'lottie-react-native';
import { Image, StyleSheet } from 'react-native';

const animations = {
  storefront: require('../../assets/loading-store.json'),
  account: require('../../assets/loading-main.json'),
  cart: require('../../assets/loading-cart.json'),
};

type Props = {
  label?: string;
  variant?: keyof typeof animations;
  size?: number;
  fullScreen?: boolean;
};

export function LoadingAnimation({ label = 'Loading', variant = 'storefront', size = 144, fullScreen = false }: Props) {
  return (
    <View style={[styles.container, fullScreen && styles.fullScreen]} accessible accessibilityRole="progressbar"
      accessibilityLabel={label} accessibilityState={{ busy: true }}>
      <Image source={require('../../assets/rss-logo.png')} accessibilityLabel="RSS Foods" resizeMode="contain" style={styles.logo} />
      <LottieView source={animations[variant]} autoPlay loop style={{ width: size, height: size }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#fff8f1' },
  fullScreen: { flex: 1 },
  logo: { width: 150, height: 66 },
});
