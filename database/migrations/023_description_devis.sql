-- Devis : description libre d'une prestation sur mesure (visible par le client sur le PDF et sa page de suivi)
SET NAMES utf8mb4;
ALTER TABLE cart_items ADD COLUMN description TEXT NULL AFTER label;
