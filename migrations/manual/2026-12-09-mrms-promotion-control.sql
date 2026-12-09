ALTER TABLE public.promotion_extraction_runs
  ADD COLUMN IF NOT EXISTS stop_requested boolean NOT NULL DEFAULT false;
