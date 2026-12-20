// Modèles fournis (20/12/2026), modifiables par la direction et les responsables communication et commercial.
// Créés au premier affichage s'ils manquent. Images servies par le site : frontend/public/emails/.
const SIGNATURE = { type: 'text', text: 'À très vite,\nL’équipe IN COMMUNICATION' };

const BUILT_IN_TEMPLATES = [
  {
    key: 'video-espace',
    name: 'Votre espace client en vidéo',
    description: 'La vidéo de 2 minutes qui montre comment utiliser l’espace client, sur ordinateur et sur téléphone. À envoyer aux nouveaux clients, ou à ceux qui ne se sont jamais connectés.',
    subject: '{{nom}}, votre espace client en 2 minutes',
    blocks: [
      { type: 'hero', title: 'Votre espace client', accent: 'en 2 minutes', text: 'Envoyer vos fichiers et vos liens Drive ou Instagram, valider vos contenus, nous écrire : tout est expliqué en vidéo.', label: 'Voir la vidéo', url: '/guide', image: '/emails/guide-espace-client.jpg', alt: 'Vidéo : votre espace client IN COMMUNICATION, sur ordinateur et sur téléphone' },
      { type: 'text', text: 'Bonjour {{nom}},\n\nVotre espace client IN COMMUNICATION est prêt. Pour bien démarrer, nous avons préparé une courte vidéo, sur ordinateur et sur téléphone.' },
      { type: 'heading', text: 'Prêt en trois étapes', align: 'center' },
      { type: 'steps', items: [
        { title: 'Connectez-vous', text: 'Avec votre adresse **{{email}}** et le mot de passe que nous vous avons transmis. Vous choisirez le vôtre à la première connexion.' },
        { title: 'Envoyez vos fichiers', text: 'Dans « Mes documents » : votre logo (le fichier source de préférence), votre charte, vos photos, vos liens Drive et Instagram.' },
        { title: 'Validez vos contenus', text: 'Chaque publication vous attend dans « À valider ». Validez-la, ou demandez une modification.' },
      ] },
      { type: 'banner', tone: 'dark', title: 'Votre espace vous attend', text: 'Sur ordinateur comme sur téléphone.', label: 'Ouvrir mon espace', url: '/espace-client/connexion' },
      { type: 'banner', tone: 'light', title: 'Une question ?', text: 'Répondez simplement à cet e-mail, ou écrivez-nous depuis « Support » dans votre espace.' },
    ],
  },
  {
    key: 'standard',
    name: 'Standard IN COM',
    description: 'Le message type aux couleurs d’IN COMMUNICATION : un titre, votre texte, un bouton. Point de départ de toute nouvelle campagne.',
    subject: 'Des nouvelles d’IN COMMUNICATION',
    blocks: [
      { type: 'heading', text: 'Le titre de votre message' },
      { type: 'text', text: 'Bonjour {{nom}},\n\nÉcrivez ici votre message. Laissez une ligne vide pour commencer un nouveau paragraphe, et entourez un mot de deux astérisques pour le mettre **en gras**.' },
      { type: 'button', label: 'Découvrir nos offres', url: '/#offres' },
      SIGNATURE,
    ],
  },
  {
    key: 'lancement',
    name: 'Lancement de l’espace client',
    description: 'L’annonce de l’espace client à toute la base : grande en-tête, ce que l’on peut y faire, et la vidéo.',
    subject: '{{nom}}, votre espace client IN COMMUNICATION est en ligne',
    blocks: [
      { type: 'hero', title: 'Votre espace client', accent: 'est en ligne', text: 'Vos projets, vos contenus à valider et votre équipe IN COM, réunis au même endroit.', label: 'Ouvrir mon espace', url: '/espace-client/connexion', image: '/emails/guide-espace-client.jpg', alt: 'L’espace client IN COMMUNICATION sur ordinateur et sur téléphone' },
      { type: 'text', text: 'Bonjour {{nom}},\n\nPlus besoin de nous envoyer vos fichiers par WhatsApp ni d’attendre un appel pour valider un visuel : tout se passe désormais dans votre espace client.' },
      { type: 'heading', text: 'Tout ce que vous pouvez y faire', align: 'center' },
      { type: 'cards', items: [
        { icon: 'services', title: 'Suivre vos projets', text: 'Votre formule, l’avancement de chaque projet et vos échéances.', label: 'Mes projets', url: '/espace-client/projets' },
        { icon: 'etoile', title: 'Valider vos contenus', text: 'Validez chaque publication, ou demandez une modification avec une note.', label: 'À valider', url: '/espace-client/a-valider' },
        { icon: 'documents', title: 'Envoyer vos fichiers', text: 'Logo, charte, photos, liens Drive et Instagram : déposés au même endroit.', label: 'Mes documents', url: '/espace-client/documents' },
        { icon: 'message', title: 'Écrire à l’équipe', text: 'Une question, une demande ? Ouvrez un ticket, nous vous répondons.', label: 'Support', url: '/espace-client/support' },
      ] },
      { type: 'banner', tone: 'dark', title: 'Pas sûr de savoir par où commencer ?', text: 'Regardez la vidéo : 2 minutes pour tout comprendre.', label: 'Voir la vidéo', url: '/guide' },
      SIGNATURE,
    ],
  },
  {
    key: 'offre',
    name: 'Offre ou promotion',
    description: 'Une offre à annoncer : le montant en grand, les conditions, un bouton.',
    subject: '{{nom}}, une offre réservée à nos clients',
    blocks: [
      { type: 'heading', text: 'Une offre réservée à nos clients' },
      { type: 'text', text: 'Bonjour {{nom}},\n\nMerci de votre confiance. Pour vous remercier, nous vous réservons une offre sur nos formules et nos services.' },
      { type: 'panel', highlight: '−10 %', text: 'Sur le renouvellement de votre formule, **jusqu’au 31 janvier**.' },
      { type: 'heading', text: 'Comment en profiter' },
      { type: 'list', items: ['Répondez à cet e-mail, ou écrivez-nous depuis votre espace client.', 'Offre non cumulable avec une autre réduction.'] },
      { type: 'button', label: 'Voir nos offres', url: '/#offres' },
      SIGNATURE,
    ],
  },
];

module.exports = { BUILT_IN_TEMPLATES };
