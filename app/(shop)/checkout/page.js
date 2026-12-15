import { getSessionUserProfile } from '../../../lib/auth/sessionAuth';
import { isActiveUser } from '../../../lib/auth/roles.mjs';
import { getPublicShopSettings } from '../../../lib/shopSettings';
import CheckoutClient from './CheckoutClient';
import Breadcrumbs from '../../components/shop/Breadcrumbs';
import { buildShopPageMetadata } from '../../../lib/shopSeo.mjs';
export const dynamic = 'force-dynamic';
export const metadata = buildShopPageMetadata({ title: 'Checkout | iLab Shop', description: 'Complete your iLab Shop order.', path: '/checkout', noindex: true });
export default async function CheckoutPage() {
  const session = await getSessionUserProfile();
  const activeAccount = session?.token?.uid && isActiveUser(session.profile);
  const profile = activeAccount ? session.profile : null;
  const settings = await getPublicShopSettings();
  return <><Breadcrumbs items={[{ label: 'Shop', href: '/' }, { label: 'Checkout' }]} /><CheckoutClient accountUid={activeAccount ? session.token.uid : null} guestMode={!activeAccount} initialCustomer={{ name: profile?.name ?? '', email: profile?.email ?? (activeAccount ? session?.token?.email : '') ?? '', phone: profile?.phone ?? '', company: { name: profile?.company?.name ?? '', registrationNumber: profile?.company?.registrationNumber ?? '', vatNumber: profile?.company?.vatNumber ?? '' }, billingAddress: profile?.billingAddress ?? '' }} locations={settings.pickupLocations.map(({ id, name, address }) => ({ id, name, address }))} /></>;
}
