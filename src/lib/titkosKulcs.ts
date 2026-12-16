// A böngészőbe kerülő Supabase-kulcs csak a nyilvános (anon / publishable) kulcs lehet. A titkos kulcs (service_role
// JWT vagy sb_secret_…) megkerülné az összes jogosultsági szabályt (RLS), ezért ha valaki tévedésből azt állítja be,
// a fordítás megáll (vite.config.ts), futás közben pedig a program nem kapcsolódik vele (supabase.ts).
// Böngészőben és Node-ban is fut (atob mindkettőben van).

/** Igaz, ha a kulcs titkos (nem kerülhet a böngészőbe). */
export function titkosKulcs(kulcs: string | undefined | null): boolean {
  const k = kulcs?.trim()
  if (!k) return false
  if (k.startsWith('sb_secret_')) return true
  const reszek = k.split('.')
  if (reszek.length !== 3) return false
  try {
    const b64 = reszek[1].replace(/-/g, '+').replace(/_/g, '/')
    const torzs = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))) as { role?: unknown }
    return torzs.role !== 'anon'
  } catch {
    return false
  }
}
