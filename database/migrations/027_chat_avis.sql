SET NAMES utf8mb4;
-- Rejouable sans risque : les tables ne sont créées que si elles manquent.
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
