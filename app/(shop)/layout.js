import ShopShell from '../components/shop/ShopShell';
import { getBrandDirectory } from '../../lib/shopCatalog';
import { isShopIndexingEnabled } from '../../lib/shopSeo.mjs';
import { getPublicShopSettings } from '../../lib/shopSettings';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return {
    title: 'iLab Shop | Professional Repair Parts',
    description: 'iLab professional shop for device repair parts and components.',
    openGraph: {
      siteName: 'iLab Shop',
      type: 'website',
      title: 'iLab Shop | Professional Repair Parts',
      description: 'iLab professional shop for device repair parts and components.',
    },
    ...(isShopIndexingEnabled() ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function PublicShopLayout({ children }) {
  const [settings, brands] = await Promise.all([getPublicShopSettings(), getBrandDirectory()]);
  return <ShopShell settings={settings} brands={brands}>{children}</ShopShell>;
}
