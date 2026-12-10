import { ScrollView, Text, View } from './themedNative';
import { router, usePathname } from 'expo-router';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Modal, StyleSheet } from 'react-native';
import { backend, message, type Address } from './backend';
import { useShop } from './shop';
import { Button, styles } from './ui';

export function DeliveryPicker() {
  const path = usePathname();
  const { session, loading, address, guestLocation, setAddress, setGuestLocation, deliveryPicker, setDeliveryPicker } = useShop();
  const [dismissed, setDismissed] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [captured, setCaptured] = useState<Address | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [retry, setRetry] = useState(0);
  const userId = session?.user.id;
  const open = Boolean(deliveryPicker);

  useEffect(() => {
    if (path !== '/' || loading || address || guestLocation || dismissed) return;
    const timer = setTimeout(() => setDeliveryPicker((current) => current ?? 'shop'), 350);
    return () => clearTimeout(timer);
  }, [path, loading, address, guestLocation, dismissed, setDeliveryPicker]);

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    void backend().from('delivery_addresses').select('id,label,address,location').eq('customer_id', userId)
      .order('created_at').then(({ data, error }) => {
        if (!active) return;
        setListError(error ? 'Could not load your saved addresses.' : '');
        setAddresses(error ? [] : data ?? []);
      });
    return () => { active = false; };
  }, [open, userId, retry]);

  function close() {
    setDismissed(true);
    setDeliveryPicker(null);
    setCaptured(null);
    setError('');
    setAddresses([]);
    setListError('');
  }

  async function locate() {
    setLocating(true);
    setError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('Allow location access to use GPS, or choose a saved address.');
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCaptured({
        id: 'gps-' + coords.latitude + '-' + coords.longitude, label: 'Current location', address: '',
        location: { coordinates: [coords.longitude, coords.latitude] },
      });
    } catch (error) { setError(message(error)); }
    finally { setLocating(false); }
  }

  function addressesPage() {
    close();
    router.push({ pathname: '/address', params: { next: deliveryPicker === 'cart' ? 'cart' : undefined } });
  }

  return <Modal visible={open} transparent animationType="fade" onRequestClose={() => { if (!locating) close(); }}>
    <View style={sheet.backdrop}>
      <View style={sheet.panel} accessibilityViewIsModal>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={sheet.content}>
          <Text style={styles.heading}>{captured ? 'Is this where we should deliver?' : 'Where should we deliver?'}</Text>
          <Text style={styles.body}>{captured ? 'Confirm your GPS location to see nearby stores.' : 'See nearby stores and delivery estimates before you shop.'}</Text>
          {captured ? <>
            <Button title="Confirm location" action={() => { setAddress(null); setGuestLocation(captured); close(); }} />
            <Button title="Choose a different location" secondary action={() => setCaptured(null)} />
          </> : <>
            <Button title={locating ? 'Finding your location…' : 'Use my current location'} disabled={locating} action={() => void locate()} />
            {userId && addresses.map((saved) => <View key={saved.id} style={styles.card}>
              <Text style={styles.label}>{saved.label}</Text>
              <Text style={styles.body}>{saved.address}</Text>
              <Button title="Deliver here" secondary disabled={locating} action={() => { setAddress(saved); setGuestLocation(null); close(); }} />
            </View>)}
            {listError ? <Button title="Retry saved addresses" secondary disabled={locating} action={() => setRetry((value) => value + 1)} /> : null}
            {userId && <Button title="Manage delivery addresses" secondary disabled={locating} action={addressesPage} />}
            <Button title={address || guestLocation ? 'Keep current destination' : 'Browse first'} secondary disabled={locating} action={close} />
          </>}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const sheet = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#171b17aa', justifyContent: 'center', padding: 20 },
  panel: { backgroundColor: '#fff', borderRadius: 22, maxHeight: '86%', width: '100%', maxWidth: 520, alignSelf: 'center' },
  content: { padding: 20, gap: 12 },
});
