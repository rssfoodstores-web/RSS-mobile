import { StatusBar } from 'expo-status-bar';
import { Image, StyleSheet, Text, View } from 'react-native';

export default function App() {
  return (
    <View style={styles.container}>
      <View style={styles.logoCard}>
        <Image
          source={require('./assets/rss-logo.png')}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="RSS Foods logo"
        />
      </View>
      <Text style={styles.title}>RSS Foods</Text>
      <Text style={styles.subtitle}>Welcome to RSS.</Text>
      <StatusBar style="dark" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff9f0',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  logoCard: {
    backgroundColor: '#ffffff',
    borderRadius: 28,
    padding: 32,
    marginBottom: 28,
    borderWidth: 1,
    borderColor: '#f4e4ce',
  },
  logo: {
    width: 168,
    height: 104,
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    color: '#27225c',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 16,
    color: '#76664e',
    marginTop: 10,
    textAlign: 'center',
  },
});
