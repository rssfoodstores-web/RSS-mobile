import { Text } from '../lib/themedNative';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useState } from 'react';

import { message } from '../lib/backend';
import { useShop } from '../lib/shop';
import { Button, Page, styles } from '../lib/ui';

export default function DeliveryLocation() {
  const { setGuestLocation } = useShop();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function locate() {
    setBusy(true);
    setError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('Allow location access to estimate delivery near you.');
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setGuestLocation({ id: 'current-location', label: 'Current location', address: '', location: { coordinates: [coords.longitude, coords.latitude] } });
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  return <Page>
    <Text style={styles.heading}>Delivery location</Text>
    <Text style={styles.body}>Use your current location to show nearby stores and estimated delivery. You can choose a saved delivery address after signing in.</Text>
    <Button title={busy ? 'Finding your location…' : 'Use current location'} disabled={busy} action={() => void locate()} />
    <Button title="Sign in for saved addresses" secondary disabled={busy} action={() => router.push('/login')} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </Page>;
}
