// Kötelező kétlépcsős azonosítás (Supabase MFA, TOTP): a jelszó után a hitelesítő alkalmazás kódja; első
// alkalommal a beállítás (QR-kód). Amíg ez nincs meg, a program semmilyen adatot nem tölt be.
import { useEffect, useState } from 'react'
import { AuthLayout } from '../../components/AuthLayout'
import { Button, Card, Field, Input } from '../../components/ui'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { PROBA_UZENET, beallitoKodProbal, beallitoKodSzukseges, kodFormazas } from '../../lib/beallitoKod'

function hibaSzoveg(uzenet: string): string {
  if (/invalid|expired/i.test(uzenet)) return 'A kód nem megfelelő vagy lejárt. Írja be a hitelesítő alkalmazásban éppen látható kódot.'
  if (/rate|too many/i.test(uzenet)) return 'Túl sok próbálkozás. Várjon egy kicsit, majd próbálja újra.'
  return uzenet
}

/**
 * csakKod (F42): a kétlépcsős belépés megvan, de a fő irodától kapott beállító kód még nincs beváltva. Beállításkor
 * (beallitas) ha a felhasználónak kód kell, a QR-kód előtt ezt kérjük, és a beállítás után váltjuk be.
 */
export function Ketlepcsos({
  beallitas,
  csakKod = false,
  beagyazott = false,
  onKesz,
}: {
  beallitas: boolean
  csakKod?: boolean
  /** A keretben: a modul tartalmi részében, nem teljes oldalas belépőképként; kijelentkezés a portálon. */
  beagyazott?: boolean
  /** A beváltás után (a keretben az adatok újratöltése; alapból a munkamenet újraellenőrzése). */
  onKesz?: () => Promise<void>
}) {
  const { signOut, mfaUjraellenorzes } = useAuth()
  const [kod, setKod] = useState('')
  const [hiba, setHiba] = useState<string | null>(null)
  const [folyamatban, setFolyamatban] = useState(false)
  const [uj, setUj] = useState<{ factorId: string; qr: string; titok: string } | null>(null)
  const [factorId, setFactorId] = useState<string | null>(null)
  const [beallitoKod, setBeallitoKod] = useState('')
  const [kodKell, setKodKell] = useState<boolean | null>(beallitas ? null : false)
  const [kodRendben, setKodRendben] = useState(false)

  useEffect(() => {
    if (!beallitas) return
    void beallitoKodSzukseges().then(setKodKell)
  }, [beallitas])

  async function kodEllenoriz(e: React.FormEvent) {
    e.preventDefault()
    setHiba(null)
    setFolyamatban(true)
    try {
      const r = await beallitoKodProbal(beallitoKod, csakKod)
      if (r === 'ok' || r === 'nem-kell') {
        if (csakKod) await (onKesz ?? mfaUjraellenorzes)()
        else setKodRendben(true)
      } else setHiba(PROBA_UZENET[r])
    } catch (err) {
      setHiba((err as Error).message)
    } finally {
      setFolyamatban(false)
    }
  }

  useEffect(() => {
    // Csak a kódnál nincs rá szükség (a keretben a kliens el sem éri az MFA-felületet).
    if (beallitas || csakKod || !supabase) return
    void supabase.auth.mfa.listFactors().then(({ data }) => setFactorId(data?.totp.find((f) => f.status === 'verified')?.id ?? null))
  }, [beallitas, csakKod])

  async function qrKeres() {
    if (!supabase) return
    setHiba(null)
    setFolyamatban(true)
    try {
      // Egy korábban félbehagyott (nem ellenőrzött) beállítás ne akadályozza az újat.
      const { data: lista } = await supabase.auth.mfa.listFactors()
      for (const f of lista?.all ?? []) {
        if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id })
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Készletkezelő ${new Date().toISOString().slice(0, 10)}` })
      if (error || !data) throw new Error(error?.message ?? 'A beállítás nem indítható.')
      setUj({ factorId: data.id, qr: data.totp.qr_code, titok: data.totp.secret })
    } catch (e) {
      setHiba(hibaSzoveg((e as Error).message))
    } finally {
      setFolyamatban(false)
    }
  }

  async function ellenoriz(e: React.FormEvent) {
    e.preventDefault()
    const id = uj?.factorId ?? factorId
    if (!supabase || !id) return
    setHiba(null)
    setFolyamatban(true)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code: kod.trim() })
    setFolyamatban(false)
    if (error) {
      setHiba(hibaSzoveg(error.message))
      return
    }
    // F42: a beállítás után a kód beváltása (ha közben lejárt, a következő oldal újra kéri).
    if (kodKell) await beallitoKodProbal(beallitoKod, true).catch(() => undefined)
    await mfaUjraellenorzes()
  }

  const kodMezo = (
    <Field label="A hitelesítő alkalmazásban látható 6 jegyű kód">
      <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={kod} onChange={(e) => setKod(e.target.value.replace(/\D/g, ''))} autoFocus required />
    </Field>
  )

  const kodUrlap = (
    <form onSubmit={kodEllenoriz} data-beallito-kod>
      <p className="mb-3 text-sm text-[var(--color-text-muted)]">
        {csakKod
          ? 'A fiókja használatához a fő irodától kapott beállító kód is kell. Ha még nincs, kérje el tőlük (személyesen vagy telefonon).'
          : 'A biztonság kedvéért a beállításhoz a fő irodától kapott, egyszer használható beállító kód is kell. Ha még nincs, kérje el tőlük (személyesen vagy telefonon).'}
      </p>
      <Field label="Beállító kód (8 számjegy)">
        <Input inputMode="numeric" autoComplete="off" placeholder="1234-5678" value={beallitoKod} onChange={(e) => setBeallitoKod(kodFormazas(e.target.value))} autoFocus required />
      </Field>
      <Button type="submit" className="w-full" disabled={folyamatban || beallitoKod.replace(/\D/g, '').length !== 8}>
        {csakKod ? 'Kód beváltása és belépés' : 'Tovább'}
      </Button>
    </form>
  )

  const kodLepes = csakKod || (beallitas && kodKell === true && !kodRendben)

  const cim = csakKod ? 'Beállító kód' : beallitas ? 'Kétlépcsős azonosítás beállítása' : 'Kétlépcsős azonosítás'
  const tartalom = (
    <>
      {beallitas && (
        <p className="mb-3 text-sm text-[var(--color-text-muted)]">
          A belépéshez a jelszó mellett egy telefonos hitelesítő alkalmazás (pl. Google Authenticator, Microsoft Authenticator) kódja is kell. Ez
          mindenkinek kötelező, egyszer kell beállítani.
        </p>
      )}
      {kodLepes ? (
        kodUrlap
      ) : beallitas && !uj ? (
        <Button type="button" className="w-full" disabled={folyamatban || kodKell === null} onClick={() => void qrKeres()}>
          QR-kód kérése
        </Button>
      ) : (
        <form onSubmit={ellenoriz}>
          {uj && (
            <div className="mb-3 text-sm">
              <p className="mb-2">1. Olvassa be a QR-kódot a hitelesítő alkalmazással:</p>
              <img src={uj.qr} alt="QR-kód a hitelesítő alkalmazáshoz" width={200} height={200} className="mx-auto bg-white p-2" />
              <p className="mt-2 text-[var(--color-text-muted)]">
                Ha nem tudja beolvasni, írja be kézzel ezt a kulcsot: <code data-totp-titok>{uj.titok}</code>
              </p>
              <p className="mt-2">2. Írja be az alkalmazás által mutatott kódot:</p>
            </div>
          )}
          {kodMezo}
          <Button type="submit" className="w-full" disabled={folyamatban || kod.length !== 6}>
            {uj ? 'Bekapcsolás és belépés' : 'Belépés'}
          </Button>
        </form>
      )}
      {hiba && (
        <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">
          {hiba}
        </p>
      )}
      {!beallitas && !csakKod && (
        <p className="mt-3 text-xs text-[var(--color-text-muted)]">
          Elveszett a telefonja? Szóljon az üzemeltetőnek: ő törölheti a régi beállítást, és belépéskor újra beállíthatja.
        </p>
      )}
      {!beagyazott && (
        <div className="mt-4 text-center text-sm">
          <button type="button" onClick={() => void signOut()} className="text-[var(--color-primary)] hover:underline">
            Kijelentkezés
          </button>
        </div>
      )}
    </>
  )

  return beagyazott ? (
    <div className="mx-auto w-full max-w-sm py-8">
      <Card>
        <h1 className="mb-3 text-lg font-semibold text-[var(--color-text)]">{cim}</h1>
        {tartalom}
      </Card>
    </div>
  ) : (
    <AuthLayout title={cim}>{tartalom}</AuthLayout>
  )
}
