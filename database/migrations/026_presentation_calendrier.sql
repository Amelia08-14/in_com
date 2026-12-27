SET NAMES utf8mb4;
-- Présentation interactive du calendrier éditorial : charte du client (couleurs, signature), lien de partage,
-- textes de présentation, et légende, pilier, objectif, appel à l'action de chaque contenu.
-- Rejouable sans risque : chaque colonne n'est ajoutée que si elle manque.
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='prospects' AND column_name='brand_primary')=0,
  'ALTER TABLE prospects ADD COLUMN brand_primary CHAR(7) NULL AFTER priority', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='prospects' AND column_name='brand_accent')=0,
  'ALTER TABLE prospects ADD COLUMN brand_accent CHAR(7) NULL AFTER brand_primary', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='prospects' AND column_name='brand_tagline')=0,
  'ALTER TABLE prospects ADD COLUMN brand_tagline VARCHAR(160) NULL AFTER brand_accent', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='editorial_calendars' AND column_name='share_token')=0,
  'ALTER TABLE editorial_calendars ADD COLUMN share_token CHAR(32) NULL UNIQUE AFTER month', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='editorial_calendars' AND column_name='intro')=0,
  'ALTER TABLE editorial_calendars ADD COLUMN intro TEXT NULL AFTER share_token', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='editorial_calendars' AND column_name='week_notes')=0,
  'ALTER TABLE editorial_calendars ADD COLUMN week_notes TEXT NULL AFTER intro', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='editorial_items' AND column_name='caption')=0,
  'ALTER TABLE editorial_items ADD COLUMN caption TEXT NULL AFTER brief', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='editorial_items' AND column_name='pillar')=0,
  'ALTER TABLE editorial_items ADD COLUMN pillar VARCHAR(80) NULL AFTER caption', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='editorial_items' AND column_name='goal')=0,
  'ALTER TABLE editorial_items ADD COLUMN goal VARCHAR(80) NULL AFTER pillar', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
SET @sql = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='editorial_items' AND column_name='cta')=0,
  'ALTER TABLE editorial_items ADD COLUMN cta VARCHAR(160) NULL AFTER goal', 'DO 0');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
