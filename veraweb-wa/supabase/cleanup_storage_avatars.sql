-- ============================================================
-- Storage kota temizliği (Free: 1.1 GB — şu an ~2.21 GB)
-- Çalıştır: Supabase Dashboard → SQL Editor
-- API 402 iken bile SQL Editor genelde çalışır.
-- ============================================================

-- ADIM A — Boyutları gör
SELECT
  bucket_id,
  count(*) AS file_count,
  pg_size_pretty(coalesce(sum((metadata->>'size')::bigint), 0)) AS total_size,
  coalesce(sum((metadata->>'size')::bigint), 0) AS bytes
FROM storage.objects
GROUP BY bucket_id
ORDER BY bytes DESC;

-- ADIM B — avatars bucket'ını tamamen boşalt (asıl yer açan adım)
DELETE FROM storage.objects
WHERE bucket_id = 'avatars';

-- ADIM C — Lead'lerdeki Storage avatar URL'lerini temizle
-- (UI fallback / harici CDN kullanır; yeniden download etmeyin)
UPDATE leads
SET instagram_profile_pic_url = NULL
WHERE instagram_profile_pic_url ILIKE '%/storage/v1/object/public/avatars/%';

UPDATE leads
SET whatsapp_profile_pic_url = NULL
WHERE whatsapp_profile_pic_url ILIKE '%/storage/v1/object/public/avatars/%';

-- ADIM D — Doğrulama
SELECT
  bucket_id,
  count(*) AS file_count,
  pg_size_pretty(coalesce(sum((metadata->>'size')::bigint), 0)) AS total_size
FROM storage.objects
GROUP BY bucket_id
ORDER BY 1;

SELECT
  count(*) FILTER (
    WHERE instagram_profile_pic_url ILIKE '%/storage/v1/object/public/avatars/%'
  ) AS ig_storage_urls_left,
  count(*) FILTER (
    WHERE whatsapp_profile_pic_url ILIKE '%/storage/v1/object/public/avatars/%'
  ) AS wa_storage_urls_left
FROM leads;
