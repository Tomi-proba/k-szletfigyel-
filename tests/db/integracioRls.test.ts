// F43/F44: az integracio séma védelmi rétege és a jogosultság-rendrakás.
// - minden integracio táblán RLS van, policy nélkül, FORCE nélkül;
// - a böngésző szerepei (anon, authenticated) se a sémát, se a portal_jelzes_jti táblát nem érik el;
// - a bejelentkezett felhasználó mentése a triggereken át továbbra is bekerül az integracio.valtozasok sorba;
// - BYPASSRLS szerep (élesben a szolgáltatás `postgres` szerepe) továbbra is lát mindent, más szerep semmit.
// Futtatás: KESZLET_TEST_DATABASE_URL=postgresql://…/keszlet_test npm test
import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DB_URL, hibakod, ment, nevebenFut, ujAdatbazis, ujCeg, type TesztFelhasznalo } from './adatbazis'

const leiras = DB_URL ? describe : describe.skip
let pool: pg.Pool
let ceg: TesztFelhasznalo

async function szerepkent<T>(szerep: string, sql: string): Promise<T[]> {
  const db = await pool.connect()
  try {
    await db.query('begin')
    await db.query(`set local role ${szerep}`)
    return (await db.query(sql)).rows as T[]
  } finally {
    await db.query('rollback')
    db.release()
  }
}

leiras('integracio séma védelme (F43) és jogosultság-rendrakás (F44)', () => {
  beforeAll(async () => {
    pool = await ujAdatbazis('integraciorls')
    ceg = await ujCeg(pool)
    await pool.query("insert into integracio.beallitas (company_id, adoszam, osszekapcsolva) values ($1, '12345678-2-42', now())", [ceg.companyId])
  })
  afterAll(async () => {
    await pool?.end()
  })

  it('minden integracio táblán RLS van, FORCE és policy nélkül', async () => {
    const { rows } = await pool.query(`
      select c.relname, c.relrowsecurity, c.relforcerowsecurity,
             (select count(*)::int from pg_policies p where p.schemaname = 'integracio' and p.tablename = c.relname) as policyk
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'integracio' and c.relkind = 'r'`)
    expect(rows.length).toBeGreaterThanOrEqual(13)
    for (const r of rows) expect([r.relname, r.relrowsecurity, r.relforcerowsecurity, r.policyk]).toEqual([r.relname, true, false, 0])
  })

  it('anon és authenticated nem éri el az integracio sémát', async () => {
    for (const szerep of ['anon', 'authenticated']) {
      expect(await hibakod(szerepkent(szerep, 'select count(*) from integracio.valtozasok'))).toBe('42501')
      expect(await hibakod(szerepkent(szerep, 'select count(*) from integracio.nonces'))).toBe('42501')
    }
  })

  it('a bejelentkezett felhasználó mentése továbbra is bekerül a változások sorába', async () => {
    const id = randomUUID()
    await ment(pool, ceg.id, randomUUID(), [
      {
        tabla: 'products',
        sor: {
          id,
          company_id: ceg.companyId,
          location_id: ceg.locationId,
          name: 'F43 próba',
          category: 'Teszt',
          unit: 'db',
          current_stock: 0,
          min_stock: 0,
          purchase_price: 100,
          sale_price: 200,
          created_at: '2026-12-16T08:00:00Z',
          updated_at: '2026-12-16T08:00:00Z',
          version: null,
        },
      },
    ])
    const { rows } = await pool.query("select count(*)::int as db from integracio.valtozasok where fajta = 'termek' and rekord_id = $1", [id])
    expect(rows[0].db).toBe(1)
  })

  it('BYPASSRLS szerep lát és ír, a policy nélküli RLS minden mást kizár', async () => {
    await pool.query('drop role if exists f43_szolgaltatas; drop role if exists f43_mas')
    await pool.query('create role f43_szolgaltatas nologin bypassrls; create role f43_mas nologin')
    for (const r of ['f43_szolgaltatas', 'f43_mas']) {
      await pool.query(`grant usage on schema integracio to ${r}; grant select, insert on all tables in schema integracio to ${r}`)
    }
    const latott = await szerepkent<{ db: number }>('f43_szolgaltatas', 'select count(*)::int as db from integracio.valtozasok')
    expect(latott[0].db).toBeGreaterThan(0)
    expect(await hibakod(szerepkent('f43_szolgaltatas', "insert into integracio.nonces (nonce) values ('f43-proba')"))).toBeNull()
    const mas = await szerepkent<{ db: number }>('f43_mas', 'select count(*)::int as db from integracio.valtozasok')
    expect(mas[0].db).toBe(0)
    expect(await hibakod(szerepkent('f43_mas', "insert into integracio.nonces (nonce) values ('f43-proba-2')"))).toBe('42501')
  })

  it('a portal_jelzes_jti táblát a böngésző szerepei nem érik el', async () => {
    for (const szerep of ['anon', 'authenticated']) {
      expect(await hibakod(szerepkent(szerep, 'select count(*) from public.portal_jelzes_jti'))).toBe('42501')
    }
  })

  it('anon nem hívhatja a névmódosító és a regisztrációs függvényt; a bejelentkezett felhasználó a saját nevét igen', async () => {
    expect(await hibakod(szerepkent('anon', "select public.update_my_name('X')"))).toBe('42501')
    expect(await hibakod(szerepkent('anon', `select public.update_member_name('${randomUUID()}', 'X')`))).toBe('42501')
    expect(await hibakod(szerepkent('authenticated', 'select public.handle_new_user()'))).toBe('42501')
    await nevebenFut(pool, ceg.id, (db) => db.query("select public.update_my_name('Új Név')"))
    const { rows } = await pool.query('select name from public.profiles where id = $1', [ceg.id])
    expect(rows[0].name).toBe('Új Név')
  })
})
