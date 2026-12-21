-- Formule sur mesure : réseaux sociaux choisis (Facebook, Instagram, TikTok…), sur le dossier et dans le devis
SET NAMES utf8mb4;
ALTER TABLE offers ADD COLUMN networks VARCHAR(200) NULL AFTER reels_month;
ALTER TABLE cart_items ADD COLUMN networks VARCHAR(200) NULL AFTER reels_month;
