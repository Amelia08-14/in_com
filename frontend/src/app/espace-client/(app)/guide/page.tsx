'use client';
// Comment utiliser votre espace (espace client) : les deux vidéos de présentation
import Link from 'next/link';
import { PageHead } from '@/components/ui';
import GuideVideos from '@/components/GuideVideos';

export default function Guide() {
  return (
    <>
      <PageHead title="Comment utiliser votre espace" sub="Deux minutes pour tout comprendre : vous connecter, envoyer vos fichiers et vos liens Drive ou Instagram, valider vos contenus et nous écrire." />
      <GuideVideos />
      <div className="card guide-next">
        <h2>Et maintenant ?</h2>
        <div className="guide-links">
          <Link href="/espace-client/documents" className="btn btn-primary">Envoyer mes fichiers</Link>
          <Link href="/espace-client/a-valider" className="btn btn-ghost">Valider mes contenus</Link>
          <Link href="/espace-client/support" className="btn btn-ghost">Poser une question</Link>
        </div>
      </div>
    </>
  );
}
