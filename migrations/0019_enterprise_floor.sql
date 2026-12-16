-- The workshop seen from above, in millimetres. NULL means not measured yet.
ALTER TABLE ent_items ADD COLUMN l_mm INTEGER CHECK (l_mm > 0);
ALTER TABLE ent_items ADD COLUMN w_mm INTEGER CHECK (w_mm > 0);
ALTER TABLE ent_items ADD COLUMN floor INTEGER NOT NULL DEFAULT 0; -- stands on the floor; the rest lies on a shelf or a bench
ALTER TABLE ent_items ADD COLUMN spots TEXT NOT NULL DEFAULT '[]'; -- for each piece [x, y, turned], or null: placed by itself
ALTER TABLE ent_products ADD COLUMN l_mm INTEGER CHECK (l_mm > 0);
ALTER TABLE ent_products ADD COLUMN w_mm INTEGER CHECK (w_mm > 0);
CREATE TABLE ent_floor (id TEXT PRIMARY KEY, l_mm INTEGER NOT NULL CHECK (l_mm > 0), w_mm INTEGER NOT NULL CHECK (w_mm > 0), gate_mm INTEGER CHECK (gate_mm > 0),
  zones TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
-- 20 × 10 m is an assumption until the owner measures the building; the gate is unknown. Zones: [x, y, length, width].
INSERT INTO ent_floor (id, l_mm, w_mm, zones, updated) VALUES ('main', 20000, 10000,
  '{"metal":[0,0,7000,3500],"weld":[7000,0,5000,3500],"plywood":[15500,0,4500,3500],"shelves":[0,3500,3000,4000],"assembly":[3000,3500,14000,4000],"gate":[17000,3500,3000,4000],"safety":[0,7500,3000,2500],"office":[3000,7500,6000,2500],"paint":[14000,7500,6000,2500]}', 0);
-- The owner's frame drawing: rear overhang 60 + 4010 to the ball; track 1736 + tyre 175, without mudguards.
UPDATE ent_products SET l_mm = 4070, w_mm = 1911 WHERE id = 'teardrop';
UPDATE ent_items SET floor = 1 WHERE id IN ('weld-main','weld-table','weld-jig','weld-screen','weld-cart','gas-bottle','fume','chop-saw','band-saw','drill-press','metal-rack','scale','bench-asm','sawhorse','hoist','shelf-main','ply-rack','compressor','power-panel','desk');
-- Only sizes that are in the line's own description or on the page of its price.
UPDATE ent_items SET l_mm = 1200, w_mm = 800 WHERE id = 'weld-table';
UPDATE ent_items SET l_mm = 2000, w_mm = 800 WHERE id = 'bench-asm';
UPDATE ent_items SET l_mm = 1200, w_mm = 540 WHERE id = 'shelf-main';
UPDATE ent_items SET l_mm = 1200, w_mm = 600 WHERE id = 'desk';
