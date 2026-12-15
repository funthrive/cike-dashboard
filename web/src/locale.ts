export type UiLanguage = 'zh-CN' | 'en';
export type LanguageChoice = UiLanguage | 'system';

const key = 'moment-language';
const listeners = new Set<() => void>();
const supported = (value: unknown): value is UiLanguage => value === 'zh-CN' || value === 'en';

export function languageFor(choice: unknown, primaryLocale: unknown): UiLanguage {
  if (supported(choice)) return choice;
  return typeof primaryLocale === 'string' && /^zh(?:[-_]|$)/i.test(primaryLocale.trim()) ? 'zh-CN' : 'en';
}

function readChoice(): LanguageChoice {
  try {
    if (typeof localStorage !== 'undefined') {
      const value = localStorage.getItem(key);
      return supported(value) ? value : 'system';
    }
  } catch { /* A private tab may deny localStorage. */ }
  const inline = typeof document === 'undefined' ? null : document.documentElement.dataset.uiLanguageChoice;
  return supported(inline) ? inline : 'system';
}
function primaryLocale() {
  return typeof navigator === 'undefined' ? null : navigator.languages?.[0] ?? navigator.language;
}

let preference = readChoice();
let effective = languageFor(preference, primaryLocale());
export const uiLanguage = () => effective;
export const languageChoice = () => preference;
const snapshot = (): LanguageChoice => preference;
export const localeSnapshot = () => snapshot();
export function subscribeLanguage(handler: () => void) {
  listeners.add(handler);
  return () => { listeners.delete(handler); };
}

function persist(choice: LanguageChoice) {
  try {
    if (choice === 'system') localStorage.removeItem(key);
    else localStorage.setItem(key, choice);
  } catch { /* settings apply for this tab even with storage disabled */ }
  if (typeof document === 'undefined') return;
  try {
    // Non-sensitive display preference, so a standalone auth error can
    // match the language before the browser bundle loads. Never a role key.
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = 'cike_locale=' + (choice === 'system' ? '; Max-Age=0' : choice + '; Max-Age=31536000')
      + '; Path=/; SameSite=Lax' + secure;
  } catch { /* local-only display preference is still active */ }
}
function refresh(fromChoice: boolean = false) {
  const next = languageFor(preference, primaryLocale());
  const changed = next !== effective;
  effective = next;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
    document.documentElement.dataset.uiLanguageChoice = preference;
  }
  if (changed || fromChoice) listeners.forEach(fn => fn());
}

export function chooseLanguage(choice: LanguageChoice) {
  if (choice !== 'system' && !supported(choice)) return;
  if (choice === preference) return;
  preference = choice;
  persist(choice);
  refresh(true);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('cike-language'));
}

if (typeof window !== 'undefined') {
  refresh();
  window.addEventListener('languagechange', () => refresh());
  window.addEventListener('cike-language', () => {
    const next = readChoice();
    if (next !== preference) {
      preference = next;
      refresh(true);
    }
  });
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    const next = readChoice();
    if (next !== preference) {
      preference = next;
      refresh(true);
      window.dispatchEvent(new Event('cike-language'));
    }
  });
}

export function bilingual(zh: string, en: string, locale: UiLanguage = uiLanguage()): string {
  return locale === 'zh-CN' ? zh : en;
}
