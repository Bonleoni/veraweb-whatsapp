/**
 * Storage bucket temizliği (kota düşürmek için).
 * Kota kısıtı kalkınca veya Pro’dayken çalıştır.
 *
 *   npx tsx --env-file=.env.local src/scripts/cleanup-storage-buckets.ts
 *   npx tsx --env-file=.env.local src/scripts/cleanup-storage-buckets.ts --bucket=business-photos
 *   npx tsx --env-file=.env.local src/scripts/cleanup-storage-buckets.ts --bucket=business-photos --dry-run
 */

import { createClient } from '@supabase/supabase-js'

const DEFAULT_BUCKETS = [
  'business-photos', // ~2 GB — asıl kota yiyen
  'google-review-media',
  'instagram-media',
  // 'avatars', // küçük; istersen ekle
  // 'template-assets',
]

const PAGE = 100
const BATCH_DELETE = 50

function parseArgs() {
  const argv = process.argv.slice(2)
  const dryRun = argv.includes('--dry-run')
  const bucketArg = argv.find((a) => a.startsWith('--bucket='))
  const buckets = bucketArg
    ? [bucketArg.split('=')[1]].filter(Boolean)
    : DEFAULT_BUCKETS
  return { dryRun, buckets }
}

async function listAllPaths(
  supabase: ReturnType<typeof createClient>,
  bucket: string,
  prefix = ''
): Promise<{ path: string; size: number }[]> {
  const out: { path: string; size: number }[] = []
  let offset = 0

  for (;;) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit: PAGE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })

    if (error) throw new Error(`[${bucket}] list ${prefix}: ${error.message}`)
    if (!data?.length) break

    for (const item of data) {
      const path = prefix ? `${prefix}/${item.name}` : item.name
      // klasör: id null / metadata yok
      const isFolder = item.id === null || item.metadata == null
      if (isFolder && !item.metadata?.size) {
        const nested = await listAllPaths(supabase, bucket, path)
        out.push(...nested)
      } else {
        out.push({ path, size: Number(item.metadata?.size || 0) })
      }
    }

    if (data.length < PAGE) break
    offset += PAGE
  }

  return out
}

async function main() {
  const { dryRun, buckets } = parseArgs()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!url || !key) {
    console.error('❌ .env.local: SUPABASE URL/KEY eksik')
    process.exit(1)
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.warn('⚠️ SERVICE_ROLE yok; silme RLS yüzünden fail olabilir.')
  }

  const supabase = createClient(url, key)
  console.log(
    dryRun
      ? '🔍 DRY-RUN — silinmeyecek, sadece liste'
      : '🗑️  Storage temizliği başlıyor...'
  )
  console.log('Buckets:', buckets.join(', '))

  let grandBytes = 0
  let grandFiles = 0

  for (const bucket of buckets) {
    console.log(`\n📦 ${bucket}`)
    let files: { path: string; size: number }[]
    try {
      files = await listAllPaths(supabase, bucket)
    } catch (err) {
      console.error(
        `❌ Liste alınamadı:`,
        err instanceof Error ? err.message : err
      )
      console.error(
        '💡 Kota 402 ise: kısa süreli Pro upgrade veya Dashboard Storage’dan sil.'
      )
      process.exit(1)
    }

    const bytes = files.reduce((s, f) => s + f.size, 0)
    console.log(
      `   ${files.length} dosya · ${(bytes / 1024 / 1024).toFixed(1)} MB`
    )
    grandBytes += bytes
    grandFiles += files.length

    if (dryRun || files.length === 0) continue

    for (let i = 0; i < files.length; i += BATCH_DELETE) {
      const chunk = files.slice(i, i + BATCH_DELETE).map((f) => f.path)
      const { error } = await supabase.storage.from(bucket).remove(chunk)
      if (error) {
        console.error(`❌ Silme hatası @${i}:`, error.message)
        process.exit(1)
      }
      console.log(
        `   silindi ${Math.min(i + BATCH_DELETE, files.length)}/${files.length}`
      )
    }
  }

  console.log(
    `\n✅ Toplam: ${grandFiles} dosya · ${(grandBytes / 1024 / 1024).toFixed(1)} MB ${dryRun ? '(dry-run)' : 'silindi / hedeflendi'}`
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
