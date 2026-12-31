-- La géométrie indexée est déroulée pour PostGIS. Seuls les contours
-- transformés ont besoin d'une copie exacte de leurs sommets éditables.
ALTER TABLE map_objects ADD COLUMN source_geometry jsonb;
