-- Clients ajoutés directement (hors site et hors commerciaux) : d'où vient le client, et qui l'a apporté
SET NAMES utf8mb4;
ALTER TABLE prospects
  MODIFY source ENUM('cold_mailing','ads','sedentaire','terrain','site','recommandation','reseau','direction','autre') NOT NULL DEFAULT 'sedentaire',
  ADD COLUMN source_detail VARCHAR(160) NULL AFTER source;
