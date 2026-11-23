// F42: egyszer használható beállító kód a kétlépcsős azonosításhoz. Akit más vett fel egy meglévő céghez, és még nincs
// beállított kétlépcsős azonosítása, annak kód kell: kód beváltása nélkül a kétlépcsős belépés (aal2) sem ad cégadatot.
// Futtatás: KESZLET_TEST_DATABASE_URL=postgresql://…/keszlet_test npm test
import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DB_URL, hibakod, ujAdatbazis, ujCeg, type TesztFelhasznalo } from './adatbazis'

const leiras = DB_URL ? describe : describe.skip
let pool: pg.Pool
let ceg: TesztFelhasznalo

async function neveben<T>(id: string, aal: 'aal1' | 'aal2', sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pool.connect()
  try {
    await db.query('begin')
    await db.query('set local role authenticated')
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [id])
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id, aal })])
    const { rows } = await db.query(sql, params)
    await db.query('commit')
    return rows as T[]
  } catch (e) {
    await db.query('rollback')
    throw e
  } finally {
    db.release()
  }
}

/** Új munkatárs meghívóval (a beállító kódot még nem váltotta be). */
async function meghivott(role: 'raktaros' | 'iroda', ellenorzottTenyezo = false): Promise<string> {
  const { rows } = await pool.query('insert into public.invites (company_id, role, assigned_location_id) values ($1, $2, $3) returning token', [
    ceg.companyId,
    role,
    role === 'raktaros' ? ceg.locationId : null,
  ])
  const id = randomUUID()
  if (ellenorzottTenyezo) {
    // Már máshol beállította (a tényező a felhasználóhoz tartozik): ezt a meghívás előtt rögzítjük.
    await pool.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, `${id}@teszt.example`, { name: role }])
    await pool.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [id])
    const email = `${id}@teszt.example`
    await pool.query('select public.meghivo_elfogadasa($1, $2)', [rows[0].token, email])
    return id
  }
  await pool.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, `${id}@teszt.example`, { invite_token: rows[0].token, name: role }])
  return id
}

const kodot = async (kinek: string) => (await neveben<{ k: string }>(ceg.id, 'aal2', 'select public.beallito_kod_keszites($1) as k', [kinek]))[0]!.k
const probal = async (id: string, aal: 'aal1' | 'aal2', kod: string, bevalt: boolean) =>
  (await neveben<{ r: string }>(id, aal, 'select public.beallito_kod_probal($1, $2) as r', [kod, bevalt]))[0]!.r
const termekek = (id: string) => neveben(id, 'aal2', 'select id from public.products')
const szukseges = async (id: string) => (await neveben<{ k: boolean }>(id, 'aal1', 'select public.beallito_kod_szukseges() as k'))[0]!.k

beforeAll(async () => {
  if (!DB_URL) return
  pool = await ujAdatbazis('beallito_kod')
  ceg = await ujCeg(pool)
  await pool.query("insert into public.products (company_id, location_id, name, category, unit) values ($1, $2, 'Alma', 'Gyümölcs', 'kg')", [ceg.companyId, ceg.locationId])
})
afterAll(async () => {
  await pool?.end()
})

leiras('beállító kód a kétlépcsős azonosításhoz (F42)', () => {
  it('a cég első tagjának nem kell; a meghívott munkatársnak kell, és kód nélkül kétlépcsős belépéssel sem lát adatot', async () => {
    expect(await szukseges(ceg.id)).toBe(false)
    expect(await termekek(ceg.id)).toHaveLength(1)
    const r = await meghivott('raktaros')
    expect(await szukseges(r)).toBe(true)
    // Például ha valaki megszerezte a jelszavát, és a saját telefonjára állította be: aal2, mégsem lát semmit.
    expect(await termekek(r)).toEqual([])
    expect(await neveben(r, 'aal2', 'select public.my_company_id() as c')).toEqual([{ c: null }])
  })

  it('a fő iroda kódot ad; a munkatárs ellenőrzi (jelszóval), majd a beállítás után beváltja; utána mindent lát', async () => {
    const r = await meghivott('raktaros')
    expect(await probal(r, 'aal1', '00000000', false)).toBe('nincs')
    const kod = await kodot(r)
    expect(kod).toMatch(/^\d{4}-\d{4}$/)
    expect(await probal(r, 'aal1', kod, false)).toBe('ok')
    // Beváltani csak a kétlépcsős beállítás után lehet.
    expect(await probal(r, 'aal1', kod, true)).toBe('nincs-ketlepcsos')
    expect(await probal(r, 'aal2', kod.replace('-', ''), true)).toBe('ok')
    expect(await szukseges(r)).toBe(false)
    expect(await termekek(r)).toHaveLength(1)
    // Egyszer használható.
    expect(await probal(r, 'aal2', kod, true)).toBe('nem-kell')
  })

  it('csak a fő iroda adhat kódot, és csak a saját cége munkatársának', async () => {
    const r = await meghivott('raktaros')
    const iroda = await meghivott('iroda')
    await pool.query('update public.ketlepcsos_beallito_kod set jovahagyva = now() where user_id = $1', [iroda])
    expect(await hibakod(neveben(iroda, 'aal2', 'select public.beallito_kod_keszites($1)', [r]))).toBe('42501')
    expect(await hibakod(neveben(r, 'aal2', 'select public.beallito_kod_keszites($1)', [r]))).toBe('42501')
    expect(await hibakod(neveben(ceg.id, 'aal1', 'select public.beallito_kod_keszites($1)', [r]))).toBe('42501')
    const masik = await ujCeg(pool, 'Másik Kft.')
    expect(await hibakod(neveben(ceg.id, 'aal2', 'select public.beallito_kod_keszites($1)', [masik.id]))).toBe('42501')
    // A táblát közvetlenül senki nem olvashatja és nem írhatja.
    expect(await hibakod(neveben(r, 'aal2', 'select * from public.ketlepcsos_beallito_kod'))).toBe('42501')
    expect(await hibakod(neveben(r, 'aal2', 'update public.ketlepcsos_beallito_kod set jovahagyva = now()'))).toBe('42501')
  })

  it('öt hibás próbálkozás után zárolva (új kód kell); a lejárt kód nem jó; az új kód a régit érvényteleníti', async () => {
    const r = await meghivott('raktaros')
    const kod = await kodot(r)
    for (let i = 0; i < 4; i++) expect(await probal(r, 'aal1', '11111111', false)).toBe('hibas')
    expect(await probal(r, 'aal1', '11111111', false)).toBe('zarolva')
    expect(await probal(r, 'aal1', kod, false)).toBe('zarolva')
    const uj = await kodot(r)
    expect(await probal(r, 'aal1', kod === uj ? '22222222' : kod, false)).toBe('hibas')
    expect(await probal(r, 'aal1', uj, false)).toBe('ok')
    await pool.query("update public.ketlepcsos_beallito_kod set kod_lejar = now() - interval '1 minute' where user_id = $1", [r])
    expect(await probal(r, 'aal1', uj, false)).toBe('lejart')
  })

  it('aki már beállította a kétlépcsős azonosítást, annak egy újabb cégnél sem kell kód; a fő iroda látja, kinek kell', async () => {
    const reg = await meghivott('iroda', true)
    expect(await szukseges(reg)).toBe(false)
    const r = await meghivott('raktaros')
    const lista = await neveben<{ user_id: string; kell: boolean }>(ceg.id, 'aal2', 'select user_id, kell from public.beallito_kod_allapot()')
    expect(lista.find((x) => x.user_id === r)?.kell).toBe(true)
    expect(lista.find((x) => x.user_id === reg)).toBeUndefined()
    // A raktáros nem látja a listát.
    await pool.query('update public.ketlepcsos_beallito_kod set jovahagyva = now() where user_id = $1', [r])
    expect(await neveben(r, 'aal2', 'select * from public.beallito_kod_allapot()')).toEqual([])
  })
})
