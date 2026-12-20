-- Campagnes e-mailing (repris d'IN NETWORK) : modèles en blocs, campagnes, destinataires, désinscriptions
SET NAMES utf8mb4;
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
