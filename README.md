# IN COM — Landing page + CRM

Plateforme IN COMMUNICATION (La Maison IN Groupe) : site vitrine et espace CRM par rôle.

| Dossier | Contenu |
|---|---|
| `frontend/` | Next.js 15 (App Router, TypeScript) : landing page `/`, CRM de l'équipe `/dashboard` (connexion `/dashboard/connexion`), espace client `/espace-client` (connexion, inscription, demandes, projets, validations, extras, support) |
| `backend/` | API Node.js / Express + MySQL (mysql2), auth JWT, règles métier des workflows |
| `database/schema.sql` | Schéma MySQL 8 |
| `scripts/` | Démarrage local (MySQL, API, front, Adminer) |
| `tools/adminer.php` | Interface d'admin MySQL en PHP (équivalent phpMyAdmin) |

## Environnement local (Mac, sans WAMP)

WAMP n'existe que sous Windows. Sur ce Mac, l'équivalent est installé en version portable dans `~/.local/opt` (sans sudo ni Homebrew) :
Node.js 26, MySQL 8.4 LTS et PHP 8.4 (pour Adminer). Sous Windows, WAMP fournit MySQL + PHP : il suffit d'importer `database/schema.sql` et d'installer Node.js.

```bash
./scripts/start-mysql.sh      # MySQL sur 127.0.0.1:3306
./scripts/setup-db.sh         # crée la base incom_crm + données de démo (une seule fois, ou pour réinitialiser)
./scripts/dev-api.sh          # API sur http://localhost:4000
./scripts/dev-web.sh          # Site + CRM sur http://localhost:3000
./scripts/adminer.sh          # Adminer sur http://localhost:8080/adminer.php (serveur 127.0.0.1, user incom / incom_local)
./scripts/stop-mysql.sh
```

Comptes de démo : `<role>@incom.dz` / `incom2026` (boutons sur la page de connexion), par ex. `ceo@`, `sedentaire@`, `terrain@`, `resp.com@`, `cc@`, `gd@`, `cm@`, `client@`.

## Rôles et modules

| Rôle | Modules |
|---|---|
| Commercial sédentaire | Univers (tous secteurs), Reporting (appels), Deals, Calendrier, SAV, Commandes client |
| Commercial terrain | Univers (ses secteurs), Reporting (visites), Deals attribués, Calendrier |
| Responsable commercial | Tout le commercial + attribution des deals terrain, demandes du site |
| Responsable communication | Dossiers (paiement → CC → répartition), quotas, tâches, validation interne des conceptions, réattribution, attribution clients ↔ GD, statistiques équipe (reprend l'ancien profil Responsable technique, supprimé) |
| Chargé de clientèle | Ses dossiers, présentation au client, validation / modification |
| Graphiste (et production) | Tâches du jour (création / modification), clients, suivi validation, reporting auto |
| Community manager | Contenus validés à publier |
| Recouvrement | Commandes validées à encaisser |
| Client | Projets, validation des contenus, commandes extra, support |

## Panier et suivi de commande (site)

Sur la landing, le visiteur compose un panier : une formule (3 ou 6 mois), des services à prix fixe et des métiers sur devis. À l’envoi, l’API recalcule les prix depuis la base, crée la fiche dans l’Univers (source « site ») et renvoie un code de suivi `IC-XXXXXX`. Le client suit l’avancement sur `/suivi/<code>` (reçue, conseiller en contact, devis envoyé, confirmée, en production, livrée). Les commerciaux font avancer chaque panier depuis **Paniers du site** dans le CRM ; la note saisie est visible par le client. Tables : `carts`, `cart_items`, `cart_events` (migration `database/migrations/002_paniers.sql`, déjà incluse dans `schema.sql`).

**Compte client obligatoire.** Pour envoyer un panier ou une demande de devis, le visiteur crée un compte sur `/espace-client/inscription` (particulier ou entreprise : nom, entreprise, téléphone, e-mail, mot de passe) ou se connecte. Le panier est conservé pendant l'inscription et se rouvre ensuite à l'étape d'envoi. Chaque inscription crée une fiche dans l'Univers rattachée au compte et notifie les commerciaux. Le client retrouve toutes ses demandes dans **Mes demandes de devis** de son espace (`/espace-client/demandes`). Les deux espaces sont séparés : un client qui ouvre `/dashboard` est renvoyé vers `/espace-client`, et un membre de l'équipe qui ouvre `/espace-client` est renvoyé vers `/dashboard`. L'inscription (10 par heure) et la connexion (20 essais par quart d'heure) sont limitées par adresse IP. Migration : `database/migrations/003_comptes_clients.sql`, déjà incluse dans `schema.sql`.

**Mon profil.** Dans l'espace client (`/espace-client/profil`), le client complète son profil : type de compte, entreprise, secteur d'activité, NIF et RC (facultatifs), contact, ville, adresse, site web et page Instagram ou Facebook. Un bandeau le lui rappelle tant que le profil est incomplet (téléphone et ville ; pour une entreprise, aussi le nom, le secteur d'activité et l'adresse). Chaque enregistrement met à jour sa fiche dans l'Univers, et ces informations apparaissent dans le détail des paniers côté équipe. Le client, comme chaque membre de l'équipe (`/dashboard/profil`), peut changer son mot de passe en donnant l'actuel. Migration : `database/migrations/004_profil_client.sql`, déjà incluse dans `schema.sql`.

Règles automatiques implémentées (d'après les workflows) : passage en Qualifié (déjà prospecté par un autre commercial / plus de 2 visites), deal terrain → responsable → commercial terrain, deal bureau auto-attribué, documents obligatoires pour un Signé, issue de deal copiée dans le reporting, retour des deals « à relancer » au créateur, aucune production sans paiement confirmé, quotas mensuels découpés en tâches quotidiennes (dimanche → jeudi), report des tâches en retard, alerte à 3 jours de retard cumulé, ratio de modifications (alerte à 30 %), réattribution forcée, notifications CRM.

## Retours de novembre 2026 (migration `005_audit_novembre.sql`)

- **Commercial** : la direction et le responsable commercial modifient et suppriment les fiches de l'Univers et les deals, s'attribuent un deal pour le gérer eux-mêmes, et déclarent des appels comme des visites. Toute l'équipe commerciale saisit des **demandes de devis** (menu Paniers et devis). Les 57 communes d'Alger sont disponibles comme secteurs.
- **Collaborateurs** : annuaire de toute l'équipe (rôle, e-mail, téléphone) visible par chacun.
- **Dossiers** : formule, montant et statut de paiement (en attente, payé, non payé) modifiables ; retour à une étape précédente avec une raison dans l'historique ; coordonnées du client visibles par l'équipe attribuée ; tâches précises (intitulé, consigne, échéance) données depuis le dossier.
- **Direction** : modification complète des comptes (e-mail, rôle, nouveau mot de passe), suppression ; menu **Site web** pour les formules (prix, textes, cadeau, ordre, masquer) et les services à la carte ; suppression des paniers et des dossiers ; notifications des événements clés dans le CRM et par e-mail (voir `deploy/DEPLOY.md`).
- **Connexion** : seuls les échecs sont comptés, par adresse IP et par e-mail, pour qu'une équipe derrière la même connexion du bureau ne se bloque pas.

## Flux de production (migration `007_flux_roles_drive.sql`)

- **Paiement = lancement** : dès que le paiement est confirmé (bouton « Confirmer le paiement » ou paiement passé à « Payé »), le CRM attribue l'équipe selon la prestation (chargé de clientèle, graphiste, community manager, photographe, développeur ou media buyer), en choisissant le collaborateur le moins chargé, passe le dossier en création et crée les tâches du jour selon la formule (posts, stories et reels). Chacun est notifié ; le client aussi. Un rôle sans collaborateur disponible ou une formule manquante est signalé à la direction et au responsable communication.
- **Documents du client** (remplace le dossier Drive, migration 014) : contrat, charte, logos et photos sont déposés directement dans le CRM, par le client (« Mes documents ») ou par l'équipe qui le suit. Ils s'ouvrent depuis le dossier, la tâche du graphiste et « Clients & quotas ».
- **Plusieurs rôles** : la direction ajoute des rôles supplémentaires à un compte (menu Utilisateurs). La personne passe d'un rôle à l'autre dans le menu, sous son nom ; elle apparaît dans les listes d'attribution de chacun de ses rôles.

## Retours des responsables (migration `014_retours_responsables.sql`)

- **Offres** : Essentiel, Pro et Premium deviennent **Visibilité**, **Fidélisation** et **Croissance** (Offre 1, 2, 3), avec sous-titre, description et objectif modifiables dans « Site web ». Les codes internes (`essentiel`, `pro`, `premium`) ne changent pas.
- **Numéro de contrat** : un seul compteur pour le bureau et le terrain. À la signature, le CRM propose le prochain numéro (dernier + 1) et refuse un numéro déjà pris. L'Univers affiche le dernier contrat signé et le prochain numéro libre. Les contrats signés avant la numérotation se saisissent dans « Modifier le dossier ».
- **Accès client automatique** : à la signature, un compte client est créé avec l'e-mail du client et un mot de passe temporaire (envoyé par e-mail si le SMTP est configuré, affiché au commercial pour le transmettre). Le client choisit son mot de passe à la première connexion. Le dossier permet de créer ou renvoyer l'accès.
- **Échéancier** : une facture par mois, à la même date que le premier paiement, créée automatiquement chaque jour où une échéance arrive. Le retard se calcule à partir des encaissements réels (les paiements soldent les échéances dans l'ordre) : un client à jour n'est jamais signalé en retard.
- **Agenda & bilan** (`/dashboard/planning`) : tâches, rendez-vous et échéances au même endroit, prévu / réalisé / en retard, par période et par personne, imprimable.
- **Tableau de bord** : tâches du jour et factures générées par le serveur chaque jour (plus besoin d'ouvrir « Mes tâches »), validations comptées à leur vraie date, fuseau horaire de l'Algérie partout, actualisation automatique chaque minute, version mobile avec menu latéral (profil, changement de rôle, déconnexion).
- **Responsable technique** : profil supprimé, ses missions passent au Responsable communication (comptes existants convertis par la migration).

## Points à valider

- Prix des services extra (`backend/src/seed.js`, table `services`) : valeurs indicatives.
- Logo : extrait de la Brand Guideline 2026 (page de couverture) en PNG transparent 994 × 1092 px, dans `frontend/public/brand/` (`logo.png`, et `logo-light.png` pour les fonds marine). Un SVG vectoriel officiel, s'il existe chez le graphiste, peut le remplacer (`logo.svg` est pris en priorité par la landing).
- Bleu de la charte : le PDF indique HEX `005395` mais RGB `0/61/166` (= `#003DA6`). `#005395` est utilisé.
- Questions ouvertes des workflows : validation finale client ou CC, canal des notifications (e-mail, WhatsApp), droits de modification des fiches Univers par le terrain.
- Notifications e-mail : brancher un SMTP dans `backend/src/util.js` (`notify`).

## Déploiement VPS

Guide complet pas à pas : [deploy/DEPLOY.md](deploy/DEPLOY.md) (GitHub, base de production sans données d’exemple, PM2, Nginx, DNS, HTTPS, mises à jour).
