// A böngészőbe csak a nyilvános Supabase-kulcs kerülhet (biztonsági átnézés, 5. pont).
import { describe, expect, it } from 'vitest'
import { titkosKulcs } from '../src/lib/titkosKulcs'

const jwt = (torzs: object) =>
  ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', Buffer.from(JSON.stringify(torzs)).toString('base64url'), 'alairas'].join('.')

describe('titkosKulcs', () => {
  it('a nyilvános kulcsokat átengedi', () => {
    expect(titkosKulcs(jwt({ iss: 'supabase', role: 'anon' }))).toBe(false)
    expect(titkosKulcs('sb_publishable_abc123')).toBe(false)
    expect(titkosKulcs(undefined)).toBe(false)
    expect(titkosKulcs('')).toBe(false)
  })
  it('a titkos kulcsokat megfogja', () => {
    expect(titkosKulcs(jwt({ iss: 'supabase', role: 'service_role' }))).toBe(true)
    expect(titkosKulcs('sb_secret_abc123')).toBe(true)
    expect(titkosKulcs(' sb_secret_abc123 ')).toBe(true)
  })
})
