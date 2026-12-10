import type { RiderPoint } from './riderData';

export function riderDirections(point: RiderPoint | null, address: string | null) {
  const location = point ? `${point.lat},${point.lng}` : address?.trim();
  if (!location) return null;
  const encoded = encodeURIComponent(location);
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${encoded}&travelmode=driving`,
    googleAndroid: `google.navigation:q=${encoded}&mode=d`,
    apple: `https://maps.apple.com/?daddr=${encoded}&dirflg=d`,
    androidPin: `geo:${point ? location : '0,0'}?q=${encoded}`,
  };
}
