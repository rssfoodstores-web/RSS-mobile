import { View } from './themedNative';
import LottieView from 'lottie-react-native';
import { StyleSheet } from 'react-native';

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
      <LottieView source={animations[variant]} autoPlay loop style={{ width: size, height: size }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center' },
  fullScreen: { flex: 1 },
});
