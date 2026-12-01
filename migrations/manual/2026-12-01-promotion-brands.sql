BEGIN;

CREATE TABLE IF NOT EXISTS promotion_brands (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS promotion_brand_names (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  brand_id integer NOT NULL REFERENCES promotion_brands(id),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  canonical boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS promotion_brand_names_case_idx ON promotion_brand_names(lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS promotion_brand_canonical_idx ON promotion_brand_names(brand_id) WHERE canonical;
CREATE INDEX IF NOT EXISTS promotion_brand_names_brand_idx ON promotion_brand_names(brand_id);
CREATE TABLE IF NOT EXISTS promotion_product_brands (
  product_id integer PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  brand_id integer NOT NULL REFERENCES promotion_brands(id),
  assigned_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS promotion_product_brands_brand_idx ON promotion_product_brands(brand_id, product_id);

COMMIT;
