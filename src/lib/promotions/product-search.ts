import 'server-only';
import { db } from '@/db';
import { sql } from 'drizzle-orm';
import { assetPath } from './validation';

export async function searchPromotionProducts(query: string, page: number, brandId?: number, missingImage = false) {
  const term = query.replace(/[\\%_]/g, '\\$&');
  const prefix = term + '%';
  const contains = '%' + term + '%';
  const results = await db.execute(sql`
    WITH matched AS MATERIALIZED (
      SELECT p.id, p.name
      FROM products p
      WHERE p.is_active
      AND EXISTS (SELECT 1 FROM store_products s WHERE s.product_id=p.id AND s.is_active)
      ${brandId ? sql`AND EXISTS (SELECT 1 FROM promotion_product_brands scope WHERE scope.product_id=p.id AND scope.brand_id=${brandId})` : sql``}
      ${missingImage ? sql`AND NOT EXISTS (
        SELECT 1
        FROM store_products s
        LEFT JOIN product_barcodes b ON b.store_product_id=s.id
        LEFT JOIN promotion_poster_catalog c ON c.barcode=b.barcode OR c.barcode=s.store_product_code
        LEFT JOIN promotion_image_library l ON l.barcode=b.barcode OR l.barcode=s.store_product_code
        WHERE s.product_id=p.id AND s.is_active
          AND (nullif(l.image,'') IS NOT NULL OR nullif(c.payload->>'image','') IS NOT NULL)
      )` : sql``}
      AND (
        p.name ILIKE ${contains}
        OR EXISTS (
          SELECT 1 FROM promotion_product_brands pb JOIN promotion_brand_names n ON n.brand_id=pb.brand_id
          WHERE pb.product_id=p.id AND n.name ILIKE ${contains}
        )
        OR EXISTS (
          SELECT 1 FROM store_products s
          LEFT JOIN product_barcodes b ON b.store_product_id=s.id
          LEFT JOIN promotion_poster_catalog c ON c.barcode=b.barcode OR c.barcode=s.store_product_code
          WHERE s.product_id=p.id AND s.is_active AND (
            upper(s.store_product_code) LIKE upper(${prefix}) OR b.barcode LIKE ${prefix}
            OR c.payload->>'brand' ILIKE ${contains}
          )
        )
        OR EXISTS (
          SELECT 1 FROM supplier_products sp
          WHERE sp.product_id=p.id AND sp.is_active AND sp.supplier_code ILIKE ${prefix}
        )
      )
      ORDER BY p.name, p.id LIMIT 21 OFFSET ${(page - 1) * 20}
    )
    SELECT p.id AS "productId", p.name, alias_data.aliases, suppliers.supplier_list AS suppliers,
           coalesce(brand.name, metadata.details->>'brand', '') AS brand,
           coalesce(metadata.details->>'weight', '') AS weight,
           coalesce(nullif(metadata.details->>'unit', ''), 'EACH') AS unit,
           CASE WHEN metadata.image ~ '^/api/promotion-images[?]asset=[a-f0-9]{64}$' THEN metadata.image
                WHEN nullif(metadata.image, '') IS NOT NULL THEN 'legacy'
                ELSE '' END AS image,
           metadata.code AS "imageCode"
    FROM matched p
    LEFT JOIN promotion_product_brands pb ON pb.product_id=p.id
    LEFT JOIN promotion_brand_names brand ON brand.brand_id=pb.brand_id AND brand.canonical
    JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('itemCode', a.item_code, 'barcode', a.barcode)
        ORDER BY (a.barcode=${query}) DESC, (upper(a.item_code)=upper(${query})) DESC, a.item_code, a.barcode) AS aliases
      FROM (
        SELECT DISTINCT s.store_product_code AS item_code, coalesce(b.barcode, '') AS barcode
        FROM store_products s LEFT JOIN product_barcodes b ON b.store_product_id=s.id
        WHERE s.product_id=p.id AND s.is_active
      ) a
    ) alias_data ON true
    JOIN LATERAL (
      SELECT coalesce(jsonb_agg(jsonb_build_object('name', supplier.name, 'code', sp.supplier_code)
        ORDER BY supplier.name), '[]'::jsonb) AS supplier_list
      FROM supplier_products sp JOIN suppliers supplier ON supplier.id=sp.supplier_id
      WHERE sp.product_id=p.id AND sp.is_active
    ) suppliers ON true
    LEFT JOIN LATERAL (
      SELECT keys.code, c.payload - 'image' AS details, coalesce(nullif(l.image, ''), c.payload->>'image') AS image
      FROM (
        SELECT s.store_product_code AS code FROM store_products s WHERE s.product_id=p.id AND s.is_active
        UNION SELECT b.barcode FROM product_barcodes b
          JOIN store_products s ON s.id=b.store_product_id
          WHERE s.product_id=p.id AND s.is_active
      ) keys
      LEFT JOIN promotion_poster_catalog c ON c.barcode=keys.code
      LEFT JOIN promotion_image_library l ON l.barcode=keys.code
      WHERE c.barcode IS NOT NULL OR l.barcode IS NOT NULL
      ORDER BY (coalesce(nullif(l.image, ''), nullif(c.payload->>'image', '')) IS NOT NULL) DESC,
               (keys.code=${query}) DESC, keys.code LIMIT 1
    ) metadata ON true
    ORDER BY p.name, p.id
  `);
  return {
    hasNext: results.length > 20,
    rows: results.slice(0, 20).map(row => ({
      ...row,
      image: typeof row.image === 'string' && assetPath.test(row.image) ? row.image
        : typeof row.image === 'string' && row.image && row.imageCode
          ? '/api/promotion-images?preview=' + encodeURIComponent(String(row.imageCode)) : '',
    })),
  };
}
