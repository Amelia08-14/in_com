/* eslint-disable @next/next/no-img-element */
import '@/styles/site/site.css';

export const metadata = { title: 'Votre espace client en vidéo — IN COMMUNICATION', description: 'Comment utiliser votre espace client IN COMMUNICATION, sur ordinateur et sur téléphone.' };

export default function GuideLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="site suivi">
      <header className="nav solid">
        <div className="container">
          <a href="/" className="brand" aria-label="IN COMMUNICATION, accueil"><img src="/brand/logo.png" alt="IN COMMUNICATION" width={994} height={1092} /></a>
          <a href="/espace-client" className="link">Mon espace client →</a>
        </div>
      </header>
      <main className="container suivi-main">{children}</main>
    </div>
  );
}
