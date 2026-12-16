import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { configDefaults, defineConfig } from 'vitest/config'
import { loadEnv, type Plugin } from 'vite'
import { fileURLToPath } from 'node:url'
import { titkosKulcs } from './src/lib/titkosKulcs.ts'

/** A keret közös csomagjai a kozos-keret/ másolatból (AWEBOLDAL TERV.md F24 KS1); a keret-csomagban külső. */
export const kozosAlias = {
  '@aweboldal/felulet/felulet.css': fileURLToPath(new URL('./kozos-keret/felulet/src/felulet.css', import.meta.url)),
  '@aweboldal/felulet': fileURLToPath(new URL('./kozos-keret/felulet/src/index.ts', import.meta.url)),
  '@aweboldal/modulok': fileURLToPath(new URL('./kozos-keret/modulok/src/index.ts', import.meta.url)),
  '@aweboldal/arak': fileURLToPath(new URL('./kozos-keret/arak/src/index.ts', import.meta.url)),
}

/** A fordítás megáll, ha a böngészőbe kerülő Supabase-kulcs titkos (service_role JWT vagy sb_secret_…). */
export const kulcsOr: Plugin = {
  name: 'keszlet-kulcsor',
  config(_c, { mode }) {
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
    if (titkosKulcs(env.VITE_SUPABASE_ANON_KEY))
      throw new Error('A VITE_SUPABASE_ANON_KEY titkos kulcs (service_role / sb_secret_). A böngészőbe csak a nyilvános (anon) kulcs kerülhet.')
  },
}

// https://vite.dev/config/
export default defineConfig({
  // Relative asset paths so the built output also works loaded straight
  // from a local file:// path (the desktop/Electron build), not just from
  // a web server root.
  base: './',
  plugins: [react(), tailwindcss(), kulcsOr],
  resolve: { alias: kozosAlias },
  // Az integrációs szolgáltatás (integracio/) és az asztali program (electron/) saját csomag, saját tesztekkel.
  test: { exclude: [...configDefaults.exclude, 'integracio/**', 'electron/**'] },
})
