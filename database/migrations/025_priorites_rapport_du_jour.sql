SET NAMES utf8mb4;
-- Priorité d'un client pour chaque personne affectée (vide : priorité générale du client), et rapport du jour à cocher.
-- Rejouable sans risque : la colonne n'est ajoutée que si elle manque.
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_assignments' AND column_name='priority')=0,
  'ALTER TABLE client_assignments ADD COLUMN priority TINYINT NULL AFTER role', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
CREATE TABLE IF NOT EXISTS daily_checks (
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
