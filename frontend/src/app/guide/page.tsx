// Page publique : les vidéos de l'espace client, vers laquelle renvoient les campagnes e-mailing
import GuideVideos from '@/components/GuideVideos';

export default function GuidePublic() {
  return (
    <div className="guide-public">
      <h1>Votre espace client, en vidéo.</h1>
      <p className="lead">Vous connecter, envoyer vos fichiers et vos liens Drive ou Instagram, valider vos contenus, nous écrire : tout est expliqué en deux minutes.</p>
      <GuideVideos />
      <p className="guide-cta"><a href="/espace-client/connexion" className="btn btn-primary">Ouvrir mon espace client</a></p>
    </div>
  );
}
