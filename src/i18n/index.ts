import en from './en.json'

// The game ships in English only. de.json stays in the repo and can be
// re-enabled by importing it here and adding it to LANGUAGES.
const dicts: Record<string, Record<string, string>> = { en }
export const LANGUAGES: { code: string; name: string }[] = [
  { code: 'en', name: 'English' },
]

let cur: Record<string, string> = en
export let lang = 'en'

export function setLanguage(code: string) {
  lang = dicts[code] ? code : 'en'
  cur = dicts[lang]
  document.documentElement.lang = lang
}

export function t(key: string, vars?: Record<string, string | number>): string {
  let s = cur[key] ?? (en as Record<string, string>)[key] ?? key
  if (vars) for (const k in vars) s = s.replace(`{${k}}`, String(vars[k]))
  return s
}

export function fmt(n: number) {
  return Math.round(n).toLocaleString('en-US')
}
