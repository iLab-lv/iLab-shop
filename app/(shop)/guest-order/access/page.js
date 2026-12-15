import GuestOrderAccessClient from './GuestOrderAccessClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Secure order access | iLab Shop', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function GuestOrderAccessPage() {
  return <GuestOrderAccessClient />;
}
