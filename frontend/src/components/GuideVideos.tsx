// Les deux vidéos « Comment utiliser votre espace client » : sur ordinateur et sur téléphone.
// Espace client (/espace-client/guide) et page publique (/guide), vers laquelle renvoient les e-mails.
import '@/styles/guide.css';
export default function GuideVideos() {
  return (
    <div className="guide-videos">
      <figure className="guide-desktop">
        <figcaption><b>Sur ordinateur</b><span>2 min 15</span></figcaption>
        <video controls preload="metadata" playsInline poster="/guide/ordinateur.jpg">
          <source src="/guide/espace-client-ordinateur.mp4" type="video/mp4" />
        </video>
      </figure>
      <figure className="guide-phone">
        <figcaption><b>Sur téléphone</b><span>2 min 19</span></figcaption>
        <video controls preload="metadata" playsInline poster="/guide/telephone.jpg">
          <source src="/guide/espace-client-telephone.mp4" type="video/mp4" />
        </video>
      </figure>
    </div>
  );
}
