import { Text, View } from '../lib/themedNative';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { Redirect, router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { useCallback, useState } from 'react';

import { backend, coordinates, message, type Address } from '../lib/backend';
import { useShop } from '../lib/shop';
import { Button, Field, Page, styles } from '../lib/ui';

export default function AddressScreen() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { session, loading, address, setAddress, guestLocation } = useShop();
  const [loadingAddresses, setLoadingAddresses] = useState(true);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [label, setLabel] = useState('');
  const [details, setDetails] = useState('');
  const [point, setPoint] = useState<Location.LocationObjectCoords | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const userId = session?.user.id;
  const guestPoint = guestLocation ? coordinates(guestLocation.location) : null;
  const confirmed = point ? { lat: point.latitude, lng: point.longitude } : guestPoint;

  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let active = true;
    setLoadingAddresses(true);
    setError('');
    void backend().from('delivery_addresses').select('id,label,address,location').eq('customer_id', userId)
      .order('created_at').then(({ data, error }) => {
        if (!active) return;
        if (error) setError(message(error));
        else setAddresses(data ?? []);
        setLoadingAddresses(false);
      });
    return () => { active = false; };
  }, [userId]));

  async function locate() {
    setBusy(true);
    setError('');
    setPoint(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error('Allow location access to add your current address, or choose a saved address.');
      setPoint((await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })).coords);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  function chooseAddress(selected: Address) {
    setAddress(selected);
    if (next === 'profile' && router.canGoBack()) {
      router.back();
      return;
    }
    router.dismissTo(next === 'cart' ? '/cart' : next === 'profile' ? '/profile' : next === 'account' ? '/account' : '/');
  }

  async function save() {
    if (!userId || !confirmed) return;
    setBusy(true);
    setError('');
    try {
      const { data, error } = await backend().from('delivery_addresses').insert({
        customer_id: userId, label: label.trim(), address: details.trim(),
        location: 'POINT(' + confirmed.lng + ' ' + confirmed.lat + ')',
      }).select('id,label,address,location').single();
      if (error) throw error;
      chooseAddress(data);
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingAnimation label="Loading addresses" variant="account" fullScreen />;
  if (!session) return <Redirect href="/" />;
  return <Page>
    {loadingAddresses ? <LoadingAnimation label="Loading saved addresses" variant="account" size={92} /> : null}
    {addresses.map((saved) => <View key={saved.id} style={styles.card}>
      <Text style={styles.label}>{saved.label}</Text>
      <Text style={styles.body}>{saved.address}</Text>
      <Button title={saved.id === address?.id ? 'Continue with this address' : 'Deliver here'} disabled={busy} action={() => chooseAddress(saved)} />
    </View>)}
    <Text style={styles.heading}>Add an address</Text>
    <Field accessibilityLabel="Address label" placeholder="Label, e.g. Home" value={label} maxLength={60} onChangeText={setLabel} />
    <Field accessibilityLabel="Street address" placeholder="House number, street, and area" value={details} maxLength={500} onChangeText={setDetails} />
    <Text style={styles.body}>Use your current location while you are at the delivery address.</Text>
    <Button title={point ? 'Update current location' : 'Use current location'} secondary disabled={busy} action={locate} />
    {confirmed ? <Text style={styles.body}>Delivery location captured.</Text> : null}
    <Button title={busy ? 'Please wait…' : 'Save and shop'} disabled={busy || !confirmed || !label.trim() || !details.trim()} action={save} />
    {busy ? <LoadingAnimation label="Updating delivery address" variant="account" size={92} /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
  </Page>;
}
