import { Redirect } from 'expo-router';
import { LoadingAnimation } from '../lib/LoadingAnimation';
import { leaveLockedAccountPage } from '../lib/DeviceAccessGate';
import { MerchantReferrals } from '../lib/MerchantStore';
import { useShop } from '../lib/shop';
import { Page } from '../lib/ui';

export default function Affiliate() {
  const { session, loading } = useShop();
  if (loading) return <LoadingAnimation label="Loading affiliate details" fullScreen />;
  if (!session) return <Redirect href="/login" />;
  return <Page><MerchantReferrals key={session.user.id} onCancel={leaveLockedAccountPage} /></Page>;
}
