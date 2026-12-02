SET NAMES utf8mb4;
-- Calendrier éditorial : chaque mois, le community manager prépare le calendrier du client (semaine par semaine),
-- le client le valide, puis les tâches de la semaine sont créées pour le graphiste. Plus de tâches quotidiennes automatiques.
CREATE TABLE IF NOT EXISTS editorial_calendars (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dossier_id INT NOT NULL,
  prospect_id INT NOT NULL,
  month CHAR(7) NOT NULL,                   -- AAAA-MM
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

CREATE TABLE IF NOT EXISTS editorial_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  calendar_id INT NOT NULL,
  week TINYINT NOT NULL,                    -- 1 à 4 (jours 1-7, 8-14, 15-21, 22-fin du mois)
  type VARCHAR(12) NOT NULL DEFAULT 'conception',     -- conception (post), story, reel, photo, video
  theme VARCHAR(200) NULL,
  brief TEXT NULL,
  publish_date DATE NULL,
  task_id INT NULL,                         -- tâche créée à la validation
  sort INT NOT NULL DEFAULT 0,
  INDEX (calendar_id),
  FOREIGN KEY (calendar_id) REFERENCES editorial_calendars(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
);

-- Dossier administratif du client : type précis de chaque pièce (registre de commerce, NIF, NIS…)
ALTER TABLE client_files ADD COLUMN doc_type VARCHAR(30) NULL AFTER category;
