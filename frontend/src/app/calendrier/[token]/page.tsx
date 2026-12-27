import type { Metadata } from 'next';
import CalendarShow from '@/components/CalendarShow';

// Lien secret partagé avec le client : jamais dans les moteurs de recherche
export const metadata: Metadata = { title: 'Calendrier éditorial', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function CalendarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CalendarShow token={token} />;
}
