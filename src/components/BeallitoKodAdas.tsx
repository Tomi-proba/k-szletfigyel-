// F42: a fő iroda a Csapat oldalon egyszer használható beállító kódot ad annak a munkatársnak, akinek a kétlépcsős
// azonosítás beállításához kód kell. A kód csak itt, egyszer látszik (az adatbázisban a lenyomata van), 24 óráig érvényes.
import { useCallback, useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatDateTime } from '../lib/format'
import { Modal } from './Modal'
import { Button } from './ui'

export interface KodAllapot {
  kell: boolean
  lejar: string | null
}

/** Kinek kell még beállító kód (a fő iroda és a tulajdonos látja); régebbi adatbázisnál üres. */
export function useBeallitoKodAllapot(cegId: string | undefined, lathato: boolean) {
  const [allapot, setAllapot] = useState<Map<string, KodAllapot>>(new Map())
  const frissit = useCallback(async () => {
    if (!supabase || !cegId || !lathato) return setAllapot(new Map())
    const { data, error } = await supabase.rpc('beallito_kod_allapot')
    if (error || !Array.isArray(data)) return setAllapot(new Map())
    setAllapot(new Map((data as { user_id: string; kell: boolean; kod_lejar: string | null }[]).map((r) => [r.user_id, { kell: r.kell, lejar: r.kod_lejar }])))
  }, [cegId, lathato])
  useEffect(() => {
    void frissit()
  }, [frissit])
  return { allapot, frissit }
}

export function BeallitoKodCella({ userId, nev, allapot, adhat, onValtozas }: { userId: string; nev: string; allapot: KodAllapot | undefined; adhat: boolean; onValtozas: () => void }) {
  const [kod, setKod] = useState<string | null>(null)
  const [hiba, setHiba] = useState<string | null>(null)
  const [fut, setFut] = useState(false)
  if (!allapot?.kell) return <span className="text-[var(--color-text-muted)]">Rendben</span>

  async function ad() {
    if (!supabase) return
    setHiba(null)
    setFut(true)
    const { data, error } = await supabase.rpc('beallito_kod_keszites', { p_user: userId })
    setFut(false)
    if (error) return setHiba(error.message)
    setKod(data as string)
    onValtozas()
  }

  return (
    <div className="flex flex-col items-start gap-1" data-beallito-kod-cella>
      <span className="text-[var(--color-warning)]">
        Beállító kód kell{allapot.lejar ? ` (kiadva, ${formatDateTime(allapot.lejar)}-ig érvényes)` : ''}
      </span>
      {adhat && (
        <Button variant="secondary" disabled={fut} onClick={() => void ad()} data-beallito-kod-adas>
          <KeyRound size={14} /> {allapot.lejar ? 'Új kód' : 'Beállító kód'}
        </Button>
      )}
      {hiba && <span className="text-xs text-[var(--color-danger)]">{hiba}</span>}
      {kod && (
        <Modal title="Beállító kód" onClose={() => setKod(null)}>
          <div className="flex flex-col gap-3 text-sm" data-beallito-kod-ablak>
            <p>
              <strong>{nev}</strong> ezzel a kóddal állíthatja be a kétlépcsős azonosítását:
            </p>
            <p className="text-center text-3xl font-bold tracking-widest tabular-nums" data-beallito-kod-ertek>
              {kod}
            </p>
            <p className="text-[var(--color-text-muted)]">
              Mondja meg neki személyesen vagy telefonon, ne e-mailben. 24 óráig érvényes, egyszer használható; ez az ablak bezárás után
              nem mutatja újra (ha kell, adjon újat – a régi akkor érvényét veszti).
            </p>
            <div className="flex justify-end">
              <Button onClick={() => setKod(null)}>Rendben</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
