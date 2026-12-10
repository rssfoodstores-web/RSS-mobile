import { Text, View } from './themedNative';
import { Camera, GeoJSONSource, Layer, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { RiderPoint } from './riderData';
import { Button, styles } from './ui';

export function RiderMap({ destination, position, name, otherStop, otherName }: {
  destination: RiderPoint; position: RiderPoint | null; name: string; otherStop: RiderPoint | null; otherName: string;
}) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const camera = useRef<CameraRef>(null);
  const points = [destination, otherStop, position].filter((point): point is RiderPoint => point !== null);
  const west = Math.min(...points.map((point) => point.lng));
  const east = Math.max(...points.map((point) => point.lng));
  const south = Math.min(...points.map((point) => point.lat));
  const north = Math.max(...points.map((point) => point.lat));
  const initial = (east - west) + (north - south) > 0.0001
    ? { bounds: [west, south, east, north] as [number, number, number, number],
      padding: { top: 42, right: 42, bottom: 42, left: 42 } }
    : { center: [destination.lng, destination.lat] as [number, number], zoom: 15 };
  if (failed) return <View style={styles.card}>
    <Text accessibilityRole="alert" style={styles.error}>Map tiles couldn’t load. You can still open the destination in another map app.</Text>
    <Button title="Retry map" secondary action={() => { setFailed(false); setAttempt((value) => value + 1); }} />
  </View>;
  return <View style={mapStyles.surface}>
    <Map key={attempt} style={mapStyles.map} mapStyle="https://tiles.openfreemap.org/styles/liberty" attribution
      onDidFailLoadingMap={() => setFailed(true)}>
      <Camera ref={camera} initialViewState={initial} />
      {position ? <GeoJSONSource id="rider-stop-line" data={{
        type: 'LineString', coordinates: [[position.lng, position.lat], [destination.lng, destination.lat]],
      }}><Layer id="rider-stop-line-layer" type="line" paint={{ 'line-color': '#69379d', 'line-width': 3, 'line-dasharray': [2, 2] }} /></GeoJSONSource> : null}
      {otherStop ? <Marker id="other-stop" lngLat={[otherStop.lng, otherStop.lat]}>
        <View style={[mapStyles.pin, mapStyles.other]} />
      </Marker> : null}
      <Marker id="delivery-stop" lngLat={[destination.lng, destination.lat]}>
        <View style={[mapStyles.pin, mapStyles.stop]} />
      </Marker>
      {position ? <Marker id="rider-position" lngLat={[position.lng, position.lat]}>
        <View style={[mapStyles.pin, mapStyles.current]} />
      </Marker> : null}
    </Map>
    <View style={mapStyles.legend}>
      <Text style={styles.body}>Orange · {name}</Text>
      {otherStop ? <Text style={styles.body}>Purple · {otherName}</Text> : null}
      {position ? <Text style={styles.body}>Blue · Your location</Text> : null}
      {position ? <Text style={mapStyles.credit}>Dashed line shows straight-line direction. Use a navigation app for the road route.</Text> : null}
      <Button title="Center map" secondary action={() => {
        void camera.current?.setStop({ ...initial, duration: 350 }).catch(() => setFailed(true));
      }} />
      <Text style={mapStyles.credit}>OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors</Text>
    </View>
  </View>;
}

const mapStyles = StyleSheet.create({
  surface: { borderColor: '#e6ded6', borderWidth: 1, borderRadius: 13, overflow: 'hidden' },
  map: { height: 265 },
  legend: { padding: 10, gap: 4 },
  pin: { width: 19, height: 19, borderRadius: 10, borderColor: 'white', borderWidth: 3 },
  stop: { backgroundColor: '#e56c18' },
  current: { backgroundColor: '#225bd5' },
  other: { backgroundColor: '#69379d' },
  credit: { fontSize: 10, color: '#5b5066' },
});
