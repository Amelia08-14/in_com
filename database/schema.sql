-- IN COM · CRM — schéma MySQL 8
-- Basé sur : Processus commercial, workflows sédentaire / terrain / graphiste, plans d'exécution par poste
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS team_reports, editorial_items, editorial_calendars, client_files, dossier_invoices, dossier_payments, dossier_items, cart_events, cart_items, carts, notifications, contact_requests, orders, services, tickets,
  task_history, task_versions, tasks, client_assignments, dossier_history, dossiers,
  deal_history, deals, reports, prospects, offers, user_sectors, sectors, users;

-- Les contrôles restent coupés pendant la création : quelques tables référencent des tables créées plus bas
-- (dossier_items → services, carts → dossiers, orders → tasks). Ils sont réactivés à la fin du fichier.

-- ───────────── Utilisateurs & rôles ─────────────
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,   -- accès temporaire : nouveau mot de passe exigé
  role ENUM(
    'admin',                     -- CEO / direction
    'responsable_commercial',
    'commercial_sedentaire',
    'commercial_terrain',
    'responsable_communication',
    'responsable_technique',
    'charge_clientele',
    'graphiste',
    'community_manager',
    'photographe',
    'media_buyer',
    'developpeur',
    'recouvrement',
    'finance',                   -- suivi des paiements clients et des commissions
    'client'
  ) NOT NULL,
  extra_roles VARCHAR(255) NULL,          -- rôles supplémentaires, séparés par des virgules
  account_type ENUM('particulier','entreprise') NULL,   -- comptes clients créés depuis le site
  company VARCHAR(160) NULL,
  activity VARCHAR(80) NULL,               -- secteur d'activité du client
  city VARCHAR(80) NULL,
  address VARCHAR(255) NULL,
  website VARCHAR(255) NULL,
  social_url VARCHAR(255) NULL,            -- page Instagram ou Facebook
  nif VARCHAR(40) NULL,
  rc VARCHAR(40) NULL,
  phone VARCHAR(40),
  daily_capacity INT NOT NULL DEFAULT 6,   -- capacité journalière (graphiste)
  active TINYINT(1) NOT NULL DEFAULT 1,
  preferences TEXT NULL,                   -- préférences d'affichage (JSON)
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sectors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE
);

CREATE TABLE user_sectors (
  user_id INT NOT NULL,
  sector_id INT NOT NULL,
  PRIMARY KEY (user_id, sector_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (sector_id) REFERENCES sectors(id) ON DELETE CASCADE
);

-- ───────────── Offres ─────────────
CREATE TABLE offers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(80) NOT NULL,
  tagline VARCHAR(160) NULL,           -- sous-titre de l'offre (« Faire connaître son entreprise »)
  price_month INT NOT NULL,           -- DA HT / mois
  posts_month INT NOT NULL DEFAULT 0,
  stories_month INT NOT NULL DEFAULT 0,
  reels_month INT NOT NULL DEFAULT 0,
  networks VARCHAR(200) NULL,          -- formule sur mesure : réseaux sociaux choisis, séparés par des virgules
  features TEXT,
  pitch VARCHAR(255) NULL,             -- description affichée sur le site
  objective VARCHAR(255) NULL,         -- objectif de l'offre
  items TEXT NULL,                     -- une ligne par avantage affiché
  gift VARCHAR(255) NULL,              -- cadeau affiché (vide = aucun)
  featured TINYINT(1) NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  custom_dossier_id INT NULL,          -- offre personnalisée d'un dossier (jamais affichée sur le site)
  INDEX (custom_dossier_id)
);

-- ───────────── Univers (prospects & clients) ─────────────
CREATE TABLE prospects (
  id INT AUTO_INCREMENT PRIMARY KEY,
  suspended_at DATETIME NULL,              -- suspendu : échéance impayée depuis plus de 7 jours, ou décision d'un responsable
  suspend_reason VARCHAR(400) NULL,        -- motif d'une suspension décidée par un responsable (vide : retard de paiement)
  suspend_grace_until DATE NULL,           -- délai accordé à la réactivation
  name VARCHAR(160) NOT NULL,
  contact_name VARCHAR(120),
  specialty VARCHAR(120),
  phone VARCHAR(40),
  email VARCHAR(160),
  maps_url VARCHAR(500),
  address VARCHAR(255),
  sector_id INT,
  source ENUM('cold_mailing','ads','sedentaire','terrain','site','recommandation','reseau','direction','autre') NOT NULL DEFAULT 'sedentaire',
  source_detail VARCHAR(160) NULL,        -- qui a apporté le client (recommandation, réseau, autre)
  label ENUM('prospect','qualifie','promesse','a_eviter','client') NOT NULL DEFAULT 'prospect',
  offer_id INT NULL,
  documents_url VARCHAR(500),
  drive_url VARCHAR(500) NULL,             -- dossier Drive partagé avec le client pour ses références
  priority TINYINT NOT NULL DEFAULT 2,     -- 1 haute, 2 normale, 3 basse
  brand_primary CHAR(7) NULL,              -- charte du client : couleur principale (#rrggbb), vide = charte IN COM
  brand_accent CHAR(7) NULL,               -- couleur secondaire
  brand_tagline VARCHAR(160) NULL,         -- signature de la marque
  client_user_id INT NULL,                 -- compte client dans le CRM
  created_by INT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (label), INDEX (sector_id), INDEX (name),
  FOREIGN KEY (sector_id) REFERENCES sectors(id) ON DELETE SET NULL,
  FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE SET NULL,
  FOREIGN KEY (client_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- ───────────── Reporting quotidien (appels & visites) ─────────────
CREATE TABLE reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  prospect_id INT NOT NULL,
  channel ENUM('appel','visite') NOT NULL,
  reason VARCHAR(30) NOT NULL,             -- raisons d'appel ou de visite : voir REASONS dans routes/commercial.js
  entry_type ENUM('prospect','deal') NOT NULL DEFAULT 'prospect',
  outcome VARCHAR(30),
  notes TEXT,
  documents_url VARCHAR(500),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (user_id, created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE
);

-- ───────────── Deals & calendrier ─────────────
CREATE TABLE deals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NOT NULL,
  type ENUM('terrain','bureau') NOT NULL,
  created_by INT NOT NULL,
  assigned_to INT NULL,
  status ENUM('a_attribuer','attribue','programme','gagne','perdu','a_relancer') NOT NULL DEFAULT 'a_attribuer',
  scheduled_at DATETIME NULL,
  kind ENUM('rdv','appel','passage_bureau') NOT NULL DEFAULT 'rdv',
  notes TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (assigned_to, status), INDEX (scheduled_at),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE deal_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  deal_id INT NOT NULL,
  user_id INT,
  action VARCHAR(40) NOT NULL,
  detail VARCHAR(255),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (deal_id) REFERENCES deals(id) ON DELETE CASCADE
);

-- ───────────── Dossiers clients (signé → livré / publié) ─────────────
CREATE TABLE dossiers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  contract_no INT NULL UNIQUE,             -- numéro du contrat (dernier + 1 à la signature)
  prospect_id INT NOT NULL,
  offer_id INT NULL,
  title VARCHAR(200) NOT NULL,
  service_type ENUM('abonnement','graphisme','photo_video','developpement','media_buying','evenementiel') NOT NULL DEFAULT 'abonnement',
  signed_by INT NULL,
  cc_id INT NULL,
  status ENUM('signe','paiement_confirme','creation_en_cours','en_attente_validation','modification_demandee','livre','publie','annule') NOT NULL DEFAULT 'signe',
  payment_mode ENUM('bureau','terrain','virement') DEFAULT 'bureau',
  payment_status ENUM('en_attente','paye','non_paye') NOT NULL DEFAULT 'en_attente',
  payment_plan VARCHAR(10) NULL,           -- complet, mensuel, acompte
  amount INT DEFAULT 0,
  engagement_months TINYINT NULL,          -- période d'engagement de la formule signée
  launch_date DATE NULL,                   -- lancement souhaité par le client (rappels J-7, J-3, J-1 et jour J)
  payment_confirmed_at DATETIME NULL,
  validated_at DATETIME NULL,              -- validé par le client, en attente de publication CM
  next_followup DATE NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (status),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE SET NULL,
  FOREIGN KEY (signed_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (cc_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE dossier_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dossier_id INT NOT NULL,
  service_id INT NULL,
  label VARCHAR(160) NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  unit_price INT NOT NULL DEFAULT 0,
  total INT NOT NULL DEFAULT 0,
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE CASCADE,
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL
);

-- Encaissements d'un dossier (paiement complet, mensualités, acompte puis reste)
CREATE TABLE dossier_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dossier_id INT NOT NULL,
  amount INT NOT NULL,
  mode VARCHAR(10) NULL,
  note VARCHAR(255) NULL,
  paid_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by INT NULL,
  INDEX (dossier_id),
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Échéancier : une facture par mois, à la même date que le premier paiement
CREATE TABLE dossier_invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dossier_id INT NOT NULL,
  seq INT NOT NULL,
  number VARCHAR(30) NOT NULL,
  label VARCHAR(160) NOT NULL,
  due_date DATE NOT NULL,
  amount INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invoice (dossier_id, seq),
  INDEX (due_date),
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE CASCADE
);

-- Documents du client déposés dans le CRM (contrat, charte, logos, photos)
CREATE TABLE client_files (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NULL,
  dossier_id INT NULL,
  category VARCHAR(20) NOT NULL DEFAULT 'document',
  doc_type VARCHAR(30) NULL,               -- pièce du dossier administratif (rc, nif, nis, ai, identite…)
  name VARCHAR(200) NOT NULL,
  mime VARCHAR(120) NULL,
  size INT NOT NULL DEFAULT 0,
  path VARCHAR(255) NOT NULL,
  uploaded_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (prospect_id), INDEX (dossier_id),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE SET NULL,
  FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Calendrier éditorial du mois (semaine par semaine), validé par le client avant de créer les tâches
CREATE TABLE editorial_calendars (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dossier_id INT NOT NULL,
  prospect_id INT NOT NULL,
  month CHAR(7) NOT NULL,                   -- AAAA-MM
  share_token CHAR(32) NULL UNIQUE,         -- lien de la présentation interactive (/calendrier/…)
  intro TEXT NULL,                          -- texte d'ouverture de la présentation
  week_notes TEXT NULL,                     -- fil conducteur des 4 semaines (tableau JSON)
  status VARCHAR(12) NOT NULL DEFAULT 'brouillon',   -- brouillon, a_valider, modifier, valide
  note VARCHAR(500) NULL,                   -- remarque du client quand il demande une modification
  created_by INT NULL,
  submitted_at DATETIME NULL,
  validated_by INT NULL,
  validated_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_calendar (dossier_id, month),
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (validated_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE editorial_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  calendar_id INT NOT NULL,
  week TINYINT NOT NULL,                    -- 1 à 4 (jours 1-7, 8-14, 15-21, 22-fin du mois)
  type VARCHAR(12) NOT NULL DEFAULT 'conception',     -- conception (post), story, reel, photo, video
  theme VARCHAR(200) NULL,
  brief TEXT NULL,
  caption TEXT NULL,                        -- légende prête à publier
  pillar VARCHAR(80) NULL,                  -- pilier éditorial
  goal VARCHAR(80) NULL,                    -- objectif de communication
  cta VARCHAR(160) NULL,                    -- appel à l'action
  publish_date DATE NULL,
  task_id INT NULL,                         -- tâche créée à la validation
  sort INT NOT NULL DEFAULT 0,
  INDEX (calendar_id),
  FOREIGN KEY (calendar_id) REFERENCES editorial_calendars(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);


CREATE TABLE dossier_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dossier_id INT NOT NULL,
  user_id INT,
  status VARCHAR(40) NOT NULL,
  note VARCHAR(500),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE CASCADE
);

-- Affectation des intervenants à un client (GD par le resp. technique, CM, CC…)
CREATE TABLE client_assignments (
  prospect_id INT NOT NULL,
  user_id INT NOT NULL,
  role VARCHAR(40) NOT NULL,
  priority TINYINT NULL,                   -- priorité du client pour cette personne : 1 haute, 2 normale, 3 basse (vide : celle du client)
  assigned_by INT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (prospect_id, user_id, role),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ───────────── Tâches de production ─────────────
CREATE TABLE commissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NOT NULL,
  user_id INT NOT NULL,
  kind ENUM('pourcentage','fixe') NOT NULL,   -- % des paiements reçus à partir d'un mois, ou montant fixe pour un mois
  value DECIMAL(12,2) NOT NULL,
  month CHAR(7) NOT NULL,                     -- AAAA-MM
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_commission (prospect_id, user_id, kind, month),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE tasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NOT NULL,
  dossier_id INT NULL,
  assigned_to INT NOT NULL,
  type ENUM('conception','story','reel','photo','video','dev') NOT NULL DEFAULT 'conception',
  part ENUM('creation','modification') NOT NULL DEFAULT 'creation',
  theme VARCHAR(200),
  brief TEXT,
  priority TINYINT NOT NULL DEFAULT 2,
  due_date DATE NOT NULL,
  status ENUM('a_faire','en_cours','validation_technique','validation_client','modification_demandee','validee','publiee') NOT NULL DEFAULT 'a_faire',
  progress TINYINT NOT NULL DEFAULT 0,     -- avancement déclaré par l'intervenant, en %
  paused TINYINT(1) NOT NULL DEFAULT 0,    -- gelée : client suspendu ou contrat annulé (suspension.js)
  modif_count INT NOT NULL DEFAULT 0,
  reassigned_from INT NULL,
  last_note VARCHAR(500),
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (assigned_to, due_date), INDEX (status),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to) REFERENCES users(id),
  FOREIGN KEY (reassigned_from) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE task_versions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  version INT NOT NULL,
  file_url VARCHAR(500) NOT NULL,
  comment VARCHAR(500),
  created_by INT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE TABLE task_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  task_id INT NOT NULL,
  user_id INT,
  action VARCHAR(40) NOT NULL,         -- creation, modification, refus, validation…
  status VARCHAR(40),
  note VARCHAR(500),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (user_id, created_at),
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

-- ───────────── SAV, commandes, services ─────────────
CREATE TABLE tickets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NOT NULL,
  department ENUM('commercial','communication','technique','facturation') NOT NULL DEFAULT 'commercial',
  subject VARCHAR(200) NOT NULL,
  message TEXT,
  status ENUM('ouvert','en_cours','resolu') NOT NULL DEFAULT 'ouvert',
  assigned_to INT NULL,
  created_by INT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE services (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  price INT NOT NULL,
  unit VARCHAR(40) DEFAULT 'unité',
  active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  prospect_id INT NOT NULL,
  service_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  price INT NOT NULL,
  status ENUM('en_attente','validee','recouvrement','payee','annulee') NOT NULL DEFAULT 'en_attente',
  validated_by INT NULL,
  note VARCHAR(500),
  task_id INT NULL,                        -- tâche de production créée au paiement
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (service_id) REFERENCES services(id),
  FOREIGN KEY (validated_by) REFERENCES users(id) ON DELETE SET NULL
);

-- ───────────── Landing page & notifications ─────────────
CREATE TABLE contact_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  company VARCHAR(160),
  phone VARCHAR(40),
  email VARCHAR(160),
  offer VARCHAR(40),
  message TEXT,
  prospect_id INT NULL,
  assigned_to INT NULL,                    -- commercial chargé de rappeler
  handled_at DATETIME NULL,                -- premier appel ou visite déclaré sur la fiche
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (assigned_to),
  CONSTRAINT fk_requests_user FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  message VARCHAR(300) NOT NULL,
  link VARCHAR(200),
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (user_id, read_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ───────────── Paniers du site (voir migrations/002_paniers.sql) ─────────────
CREATE TABLE carts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(12) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  company VARCHAR(160),
  phone VARCHAR(40),
  email VARCHAR(160),
  message TEXT,
  prospect_id INT NULL,
  dossier_id INT NULL,                     -- dossier créé à la signature : le panier suit ensuite ce dossier
  user_id INT NULL,                        -- compte client qui a envoyé le panier
  created_by INT NULL,                     -- membre de l'équipe qui a saisi la demande de devis
  assigned_to INT NULL,
  status ENUM('recue','contactee','devis_envoye','confirmee','en_production','livree','annulee') NOT NULL DEFAULT 'recue',
  total_once INT NOT NULL DEFAULT 0,
  total_monthly INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE SET NULL,
  CONSTRAINT fk_carts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_carts_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_carts_dossier FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE SET NULL
);

CREATE TABLE cart_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cart_id INT NOT NULL,
  kind ENUM('offer','service','devis','custom') NOT NULL,   -- custom : formule sur mesure saisie par un commercial
  ref VARCHAR(40) NOT NULL,
  label VARCHAR(160) NOT NULL,
  description TEXT NULL,                   -- explication d'une prestation sur mesure, visible par le client
  months INT NULL,
  quantity INT NOT NULL DEFAULT 1,
  unit_price INT NOT NULL DEFAULT 0,
  total INT NOT NULL DEFAULT 0,
  posts_month INT NULL,                    -- quotas mensuels d'une formule sur mesure
  stories_month INT NULL,
  reels_month INT NULL,
  networks VARCHAR(200) NULL,              -- réseaux sociaux de la formule sur mesure
  FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE
);

CREATE TABLE cart_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cart_id INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  note VARCHAR(500),
  user_id INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Journal de l'équipe communication : déplacements avec raison, avancement, échanges client, rapport du jour
CREATE TABLE team_reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  prospect_id INT NULL,
  task_id INT NULL,
  kind VARCHAR(12) NOT NULL,                -- deplacement, avancement, echange, journee, calendrier
  channel VARCHAR(12) NULL,                 -- échange client : appel, whatsapp, email, reunion, autre
  progress TINYINT NULL,                    -- avancement de la tâche, en %
  from_date DATE NULL,                      -- déplacement : ancienne et nouvelle date
  to_date DATE NULL,
  note VARCHAR(1000) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (created_at), INDEX (user_id, created_at), INDEX (prospect_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

CREATE TABLE daily_checks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  report_id INT NOT NULL,                   -- rapport du jour (team_reports, kind = journee)
  task_id INT NULL,                         -- vide : autre travail ajouté à la main
  label VARCHAR(200) NOT NULL,
  client_name VARCHAR(160) NULL,
  done TINYINT(1) NOT NULL DEFAULT 0,
  rendered TINYINT(1) NOT NULL DEFAULT 0,   -- rendue ou publiée dans le CRM ce jour-là
  late TINYINT(1) NOT NULL DEFAULT 0,
  note VARCHAR(500) NULL,
  FOREIGN KEY (report_id) REFERENCES team_reports(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

-- Campagnes e-mailing (021)
CREATE TABLE IF NOT EXISTS email_templates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  description VARCHAR(1000) NULL,
  subject VARCHAR(200) NOT NULL,
  blocks JSON NOT NULL,
  built_in VARCHAR(40) NULL,               -- modèle fourni : modifiable, jamais supprimé
  updated_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_template_builtin (built_in),
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS email_campaigns (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  subject VARCHAR(200) NOT NULL,
  blocks JSON NOT NULL,
  template_id INT NULL,
  audiences VARCHAR(255) NOT NULL DEFAULT '',   -- publics choisis, séparés par des virgules
  extra_emails TEXT NULL,
  excluded_emails TEXT NULL,                    -- adresses décochées, une par ligne
  status ENUM('brouillon','envoi','envoyee','arretee') NOT NULL DEFAULT 'brouillon',
  created_by INT NULL,
  sent_by INT NULL,
  started_at DATETIME NULL,
  finished_at DATETIME NULL,
  stopped_reason VARCHAR(600) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (status),
  FOREIGN KEY (template_id) REFERENCES email_templates(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (sent_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS email_campaign_recipients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  campaign_id INT NOT NULL,
  email VARCHAR(160) NOT NULL,
  name VARCHAR(160) NULL,
  company VARCHAR(160) NULL,
  prospect_id INT NULL,
  status ENUM('attente','envoye','echec','ignore') NOT NULL DEFAULT 'attente',
  error VARCHAR(1000) NULL,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_campaign_email (campaign_id, email),
  INDEX (campaign_id, status),
  FOREIGN KEY (campaign_id) REFERENCES email_campaigns(id) ON DELETE CASCADE,
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS email_unsubscribes (
  email VARCHAR(160) PRIMARY KEY,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Discussion interne de l'équipe communication. conv : 'equipe' (tout le monde) ou 'dm:<petit id>-<grand id>' (deux personnes)
CREATE TABLE IF NOT EXISTS chat_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  conv VARCHAR(40) NOT NULL,
  user_id INT NULL,
  body TEXT NOT NULL,
  deleted_at DATETIME NULL,                 -- supprimé par son auteur : le texte est effacé
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (conv, id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS chat_reads (
  user_id INT NOT NULL,
  conv VARCHAR(40) NOT NULL,
  last_id INT NOT NULL DEFAULT 0,           -- dernier message lu
  PRIMARY KEY (user_id, conv),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
-- Avis de l'équipe sur son utilisation du CRM, avec la suite donnée
CREATE TABLE IF NOT EXISTS crm_feedback (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  kind ENUM('probleme','difficulte','idee','positif') NOT NULL,
  page VARCHAR(80) NULL,
  rating TINYINT NULL,                      -- facilité d'utilisation, de 1 à 5
  body TEXT NOT NULL,
  status ENUM('nouveau','en_cours','fait','non_retenu') NOT NULL DEFAULT 'nouveau',
  reply VARCHAR(1000) NULL,
  replied_by INT NULL,
  replied_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (status, created_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (replied_by) REFERENCES users(id) ON DELETE SET NULL
);

-- Factures et décharges (reçus d'espèces). Le document est figé à sa création : il n'est jamais modifié ni supprimé, seulement annulé.
CREATE TABLE IF NOT EXISTS finance_docs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('facture','decharge') NOT NULL,
  year SMALLINT NOT NULL,
  seq INT NOT NULL,                         -- numérotation continue, par type et par année
  number VARCHAR(24) NOT NULL UNIQUE,
  prospect_id INT NULL,
  client_name VARCHAR(200) NOT NULL,
  doc_date DATE NOT NULL,
  total DECIMAL(14,2) NOT NULL,             -- montant à payer (facture) ou reçu (décharge)
  data JSON NOT NULL,                       -- contenu figé : agence, client, lignes, taxes, paiement
  created_by INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at DATETIME NULL,
  cancelled_by INT NULL,
  cancel_reason VARCHAR(300) NULL,
  UNIQUE KEY uq_finance_doc (kind, year, seq),
  INDEX (prospect_id),
  FOREIGN KEY (prospect_id) REFERENCES prospects(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (cancelled_by) REFERENCES users(id) ON DELETE SET NULL
);
-- Informations légales de l'agence imprimées sur ces documents (une seule ligne)
CREATE TABLE IF NOT EXISTS finance_settings (
  id TINYINT PRIMARY KEY DEFAULT 1,
  data JSON NOT NULL,
  updated_by INT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);

SET FOREIGN_KEY_CHECKS = 1;
