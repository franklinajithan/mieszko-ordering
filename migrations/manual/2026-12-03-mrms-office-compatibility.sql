BEGIN;

-- Keep the existing ADM records and add the tables/column on older MRMS copies.
CREATE TABLE IF NOT EXISTS public.adm_shop_assortments (
  store_id integer PRIMARY KEY REFERENCES public.stores(id),
  items jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS public.adm_shop_catalogs (
  store_id integer PRIMARY KEY REFERENCES public.stores(id),
  items jsonb NOT NULL,
  previous_date date
);
CREATE TABLE IF NOT EXISTS public.adm_orders (
  store_id integer NOT NULL REFERENCES public.stores(id),
  delivery_date date NOT NULL,
  quantities jsonb NOT NULL,
  physical_stock jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, delivery_date)
);
ALTER TABLE public.adm_orders ADD COLUMN IF NOT EXISTS physical_stock jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.promotion_bulk_data (
  import_id text NOT NULL,
  row_number integer NOT NULL,
  barcode text,
  source_file text,
  payload jsonb NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (import_id, row_number)
);

-- The office endpoints formerly created these tables on first access.
-- Status and deal records remain read-only to the MRMS web application.
CREATE TABLE IF NOT EXISTS public.nebula_promotion_runs (
  id text PRIMARY KEY,
  status text NOT NULL,
  started_at timestamptz DEFAULT now(),
  finished_at timestamptz,
  error text
);
CREATE TABLE IF NOT EXISTS public.nebula_promotion_deals (
  store text NOT NULL,
  item_code text NOT NULL,
  deal_key text NOT NULL,
  barcode text NOT NULL,
  product_name text,
  promotion_name text,
  raw_offer text,
  formatted_offer text,
  activation_setting text,
  start_date timestamptz,
  end_date timestamptz,
  until_further_notice boolean DEFAULT false,
  status text NOT NULL,
  first_detected_at timestamptz DEFAULT now(),
  last_updated_at timestamptz DEFAULT now(),
  last_verified_at timestamptz DEFAULT now(),
  deactivated_at timestamptz,
  last_run_id text,
  PRIMARY KEY (store, item_code, deal_key)
);
CREATE INDEX IF NOT EXISTS idx_nebula_promo_item ON public.nebula_promotion_deals(item_code);
CREATE INDEX IF NOT EXISTS idx_nebula_promo_store_status ON public.nebula_promotion_deals(store, status);

COMMIT;
