// F42: egyszer használható beállító kód a kétlépcsős azonosításhoz. Akit más vett fel egy meglévő céghez, annak a
// beállításhoz a fő irodától kapott kód is kell (az adatbázis kód nélkül a kétlépcsős belépéssel sem ad cégadatot).
import { supabase } from './supabase'

export type ProbaEredmeny = 'ok' | 'hibas' | 'lejart' | 'zarolva' | 'nincs' | 'nem-kell' | 'nincs-ketlepcsos'

export const PROBA_UZENET: Record<Exclude<ProbaEredmeny, 'ok' | 'nem-kell'>, string> = {
  hibas: 'A kód nem jó. Ellenőrizze, és írja be újra.',
  lejart: 'A kód lejárt (24 óráig érvényes). Kérjen újat a fő irodától.',
  zarolva: 'Túl sok hibás próbálkozás. Kérjen új kódot a fő irodától.',
  nincs: 'Még nincs érvényes beállító kódja. Kérje el a fő irodától.',
  'nincs-ketlepcsos': 'Előbb állítsa be a kétlépcsős azonosítást.',
}

/** Kell-e a bejelentkezett felhasználónak beállító kód. Ha az adatbázis még nem ismeri (régebbi séma), nem kell. */
export async function beallitoKodSzukseges(): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('beallito_kod_szukseges')
  return !error && data === true
}

/** A kód ellenőrzése (bevalt: false) vagy beváltása a kétlépcsős beállítás után (bevalt: true). */
export async function beallitoKodProbal(kod: string, bevalt: boolean): Promise<ProbaEredmeny> {
  if (!supabase) return 'nincs'
  const { data, error } = await supabase.rpc('beallito_kod_probal', { p_kod: kod, p_bevalt: bevalt })
  if (error) throw new Error('A kód most nem ellenőrizhető. Próbálja újra.')
  return data as ProbaEredmeny
}

/** A kód beírásának formája: 8 számjegy, kötőjellel a közepén (pl. 4827-1956). */
export function kodFormazas(be: string): string {
  const d = be.replace(/\D/g, '').slice(0, 8)
  return d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d
}
