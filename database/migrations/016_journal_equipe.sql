SET NAMES utf8mb4;
-- Journal de l'équipe communication : déplacements de tâches (avec la raison), avancement,
-- échanges avec le client et rapport du jour. Suivi par le responsable communication.
CREATE TABLE IF NOT EXISTS team_reports (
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
ALTER TABLE tasks ADD COLUMN progress TINYINT NOT NULL DEFAULT 0 AFTER status;
