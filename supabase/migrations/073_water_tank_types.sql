-- Water tank types in the materials catalog.
--
-- The catalog itself is code (src/lib/catalog/waterTanks.json, merged into
-- src/lib/materials.ts): vertical/standard, slimline, underground and
-- cone-bottom tanks from 500 to 10,000 L, ids tank-<type>-<litres>. None has
-- a price yet; they stay unpriced until the owner confirms one.
--
-- This migration adds the names suppliers use for them to material_aliases,
-- so Admin → Scraper review can match supplier price candidates (for example
-- from scripts/pricing/facebook_prices.py) to the right tank. Confirming a
-- match there stays the owner's job. No new table, so no new grants: the
-- existing material_aliases policies (010) apply. Safe to run twice.

INSERT INTO material_aliases (material_code, alias_name, confidence_score)
SELECT v.material_code, v.alias_name, 1.0
FROM (VALUES
    ('tank-vertical-500', 'vertical tank 500l'),
    ('tank-vertical-500', '500l vertical tank'),
    ('tank-vertical-500', 'standard tank 500l'),
    ('tank-vertical-500', '500l standard tank'),
    ('tank-vertical-1000', 'vertical tank 1000l'),
    ('tank-vertical-1000', '1000l vertical tank'),
    ('tank-vertical-1000', 'standard tank 1000l'),
    ('tank-vertical-1000', '1000l standard tank'),
    ('tank-vertical-2500', 'vertical tank 2500l'),
    ('tank-vertical-2500', '2500l vertical tank'),
    ('tank-vertical-2500', 'standard tank 2500l'),
    ('tank-vertical-2500', '2500l standard tank'),
    ('tank-vertical-5000', 'vertical tank 5000l'),
    ('tank-vertical-5000', '5000l vertical tank'),
    ('tank-vertical-5000', 'standard tank 5000l'),
    ('tank-vertical-5000', '5000l standard tank'),
    ('tank-vertical-10000', 'vertical tank 10000l'),
    ('tank-vertical-10000', '10000l vertical tank'),
    ('tank-vertical-10000', 'standard tank 10000l'),
    ('tank-vertical-10000', '10000l standard tank'),
    ('tank-slimline-500', 'slimline tank 500l'),
    ('tank-slimline-500', '500l slimline tank'),
    ('tank-slimline-500', 'slim line tank 500l'),
    ('tank-slimline-500', '500l slim line tank'),
    ('tank-slimline-1000', 'slimline tank 1000l'),
    ('tank-slimline-1000', '1000l slimline tank'),
    ('tank-slimline-1000', 'slim line tank 1000l'),
    ('tank-slimline-1000', '1000l slim line tank'),
    ('tank-slimline-2500', 'slimline tank 2500l'),
    ('tank-slimline-2500', '2500l slimline tank'),
    ('tank-slimline-2500', 'slim line tank 2500l'),
    ('tank-slimline-2500', '2500l slim line tank'),
    ('tank-slimline-5000', 'slimline tank 5000l'),
    ('tank-slimline-5000', '5000l slimline tank'),
    ('tank-slimline-5000', 'slim line tank 5000l'),
    ('tank-slimline-5000', '5000l slim line tank'),
    ('tank-underground-1000', 'underground tank 1000l'),
    ('tank-underground-1000', '1000l underground tank'),
    ('tank-underground-1000', 'under ground tank 1000l'),
    ('tank-underground-1000', '1000l under ground tank'),
    ('tank-underground-2500', 'underground tank 2500l'),
    ('tank-underground-2500', '2500l underground tank'),
    ('tank-underground-2500', 'under ground tank 2500l'),
    ('tank-underground-2500', '2500l under ground tank'),
    ('tank-underground-5000', 'underground tank 5000l'),
    ('tank-underground-5000', '5000l underground tank'),
    ('tank-underground-5000', 'under ground tank 5000l'),
    ('tank-underground-5000', '5000l under ground tank'),
    ('tank-underground-10000', 'underground tank 10000l'),
    ('tank-underground-10000', '10000l underground tank'),
    ('tank-underground-10000', 'under ground tank 10000l'),
    ('tank-underground-10000', '10000l under ground tank'),
    ('tank-cone-bottom-500', 'cone bottom tank 500l'),
    ('tank-cone-bottom-500', '500l cone bottom tank'),
    ('tank-cone-bottom-500', 'cone-bottom tank 500l'),
    ('tank-cone-bottom-500', '500l cone-bottom tank'),
    ('tank-cone-bottom-1000', 'cone bottom tank 1000l'),
    ('tank-cone-bottom-1000', '1000l cone bottom tank'),
    ('tank-cone-bottom-1000', 'cone-bottom tank 1000l'),
    ('tank-cone-bottom-1000', '1000l cone-bottom tank'),
    ('tank-cone-bottom-2500', 'cone bottom tank 2500l'),
    ('tank-cone-bottom-2500', '2500l cone bottom tank'),
    ('tank-cone-bottom-2500', 'cone-bottom tank 2500l'),
    ('tank-cone-bottom-2500', '2500l cone-bottom tank'),
    ('tank-cone-bottom-5000', 'cone bottom tank 5000l'),
    ('tank-cone-bottom-5000', '5000l cone bottom tank'),
    ('tank-cone-bottom-5000', 'cone-bottom tank 5000l'),
    ('tank-cone-bottom-5000', '5000l cone-bottom tank'),
    ('tank-cone-bottom-10000', 'cone bottom tank 10000l'),
    ('tank-cone-bottom-10000', '10000l cone bottom tank'),
    ('tank-cone-bottom-10000', 'cone-bottom tank 10000l'),
    ('tank-cone-bottom-10000', '10000l cone-bottom tank')
) AS v(material_code, alias_name)
WHERE NOT EXISTS (
    SELECT 1 FROM material_aliases a
    WHERE a.material_code = v.material_code AND lower(a.alias_name) = v.alias_name
);
