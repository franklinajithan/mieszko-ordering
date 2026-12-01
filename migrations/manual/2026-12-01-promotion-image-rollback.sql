BEGIN;

CREATE OR REPLACE FUNCTION promotion_materialise_legacy_images() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  prefix constant text := '/api/promotion-images?asset=';
BEGIN
  IF to_regclass('promotion_image_library') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM promotion_image_library l LEFT JOIN promotion_image_assets a
        ON a.digest=substr(l.image,length(prefix)+1)
        WHERE starts_with(l.image,prefix) AND a.digest IS NULL
    ) THEN
      RAISE EXCEPTION 'Missing promotion image bytes; legacy rollback stopped';
    END IF;
    UPDATE promotion_image_library l
      SET image='data:'||a.mime||';base64,'||replace(encode(a.bytes,'base64'),chr(10),'')
      FROM promotion_image_assets a WHERE l.image=prefix||a.digest;
  END IF;
  IF to_regclass('promotion_poster_batches') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM promotion_poster_batches b
      CROSS JOIN LATERAL jsonb_array_elements(b.payload) AS r
      LEFT JOIN promotion_image_assets a ON a.digest=substr(r->>'image',length(prefix)+1)
      WHERE starts_with(r->>'image',prefix) AND a.digest IS NULL
    ) THEN
      RAISE EXCEPTION 'Missing promotion image bytes; legacy rollback stopped';
    END IF;
    UPDATE promotion_poster_batches b
      SET payload=(
        SELECT jsonb_agg(CASE WHEN a.digest IS NULL THEN r.item ELSE jsonb_set(r.item,'{image}',
          to_jsonb('data:'||a.mime||';base64,'||replace(encode(a.bytes,'base64'),chr(10),''))) END ORDER BY r.position)
        FROM jsonb_array_elements(b.payload) WITH ORDINALITY AS r(item,position)
        LEFT JOIN promotion_image_assets a ON r.item->>'image'=prefix||a.digest
      )
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(b.payload) AS r WHERE starts_with(r->>'image',prefix));
  END IF;
END;
$$;

COMMIT;
