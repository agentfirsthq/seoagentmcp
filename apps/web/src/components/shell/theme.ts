export type Theme = 'light' | 'dark';
export type ThemeChoice = Theme | 'system';

const THEME_KEY = 'theme';
const NAV_KEY = 'nav';
const LOOK_KEY = 'appearance';
const THEME_EVENT = 'themechange';

/** Runs before paint: stored theme (else the OS preference), appearance overrides and sidebar state, so SSR markup carries none. */
export const themeBootScript = `try{var d=document.documentElement,t=localStorage.getItem('${THEME_KEY}');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';d.dataset.theme=t;var a=JSON.parse(localStorage.getItem('${LOOK_KEY}')||'{}');for(var k in a)if(k.indexOf('--')===0)d.style.setProperty(k,a[k]);if(localStorage.getItem('${NAV_KEY}')==='rail')d.dataset.nav='rail'}catch(e){document.documentElement.dataset.theme='light'}`;

const osTheme = (): Theme =>
  matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

export const currentTheme = (): Theme =>
  typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
    ? 'dark'
    : 'light';

export function storedTheme(): ThemeChoice {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

export function setTheme(t: ThemeChoice) {
  document.documentElement.dataset.theme = t === 'system' ? osTheme() : t;
  try {
    if (t === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, t);
  } catch {}
  window.dispatchEvent(new Event(THEME_EVENT));
}

export function onThemeChange(fn: () => void) {
  window.addEventListener(THEME_EVENT, fn);
  return () => window.removeEventListener(THEME_EVENT, fn);
}

export const isRail = () =>
  typeof document !== 'undefined' && document.documentElement.dataset.nav === 'rail';

export function setRail(on: boolean) {
  if (on) document.documentElement.dataset.nav = 'rail';
  else delete document.documentElement.dataset.nav;
  try {
    localStorage.setItem(NAV_KEY, on ? 'rail' : 'full');
  } catch {}
}

type Option = { id: string; label: string; vars: Record<string, string> };

const option = (id: string, label: string, vars: Record<string, string>): Option => ({
  id,
  label,
  vars,
});

/** The first option of each group equals the defaults in tokens.css. */
export const LOOK = {
  accent: [
    option('blue', 'Blue', { '--accent-h': '258' }),
    option('violet', 'Violet', { '--accent-h': '292' }),
    option('pink', 'Pink', { '--accent-h': '350' }),
    option('coral', 'Coral', { '--accent-h': '28' }),
    option('amber', 'Amber', { '--accent-h': '65' }),
    option('green', 'Green', { '--accent-h': '150' }),
    option('teal', 'Teal', { '--accent-h': '195' }),
  ],
  palette: [
    option('neutral', 'Neutral', { '--tint-c': '0', '--tint-h': '0' }),
    option('slate', 'Slate', { '--tint-c': '0.012', '--tint-h': '255' }),
    option('stone', 'Stone', { '--tint-c': '0.01', '--tint-h': '70' }),
    option('sage', 'Sage', { '--tint-c': '0.012', '--tint-h': '150' }),
    option('plum', 'Plum', { '--tint-c': '0.012', '--tint-h': '310' }),
  ],
  radius: [
    option('soft', 'Soft', { '--radius-scale': '1' }),
    option('sharp', 'Sharp', { '--radius-scale': '0.4' }),
    option('round', 'Round', { '--radius-scale': '1.5' }),
  ],
  font: [
    option('inter', 'Inter', {
      '--font-sans': "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif",
    }),
    option('system', 'System', {
      '--font-sans': 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    }),
    option('mono', 'Mono', {
      '--font-sans': "ui-monospace, SFMono-Regular, 'JetBrains Mono', monospace",
    }),
  ],
  size: [
    option('m', 'Default', { '--font-scale': '1' }),
    option('s', 'Compact', { '--font-scale': '0.93' }),
    option('l', 'Large', { '--font-scale': '1.08' }),
    option('xl', 'Larger', { '--font-scale': '1.16' }),
  ],
} as const satisfies Record<string, Option[]>;

export type LookGroup = keyof typeof LOOK;
export type Look = Record<LookGroup, string>;

const groups = Object.keys(LOOK) as LookGroup[];

export const DEFAULT_LOOK = Object.fromEntries(groups.map((g) => [g, LOOK[g][0].id])) as Look;

/** What the owner changed from the defaults, as stored on the server. */
export type Appearance = Partial<Record<LookGroup | 'theme', string>>;

export function appearance(): Appearance {
  const look = currentLook();
  const theme = storedTheme();
  return {
    ...(theme !== 'system' && { theme }),
    ...Object.fromEntries(
      groups.filter((g) => look[g] !== DEFAULT_LOOK[g]).map((g) => [g, look[g]]),
    ),
  };
}

export function applyAppearance(a: Appearance) {
  setLook({ ...DEFAULT_LOOK, ...a });
  setTheme(a.theme === 'light' || a.theme === 'dark' ? a.theme : 'system');
}

function readOverrides(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function currentLook(): Look {
  const saved = readOverrides();
  return Object.fromEntries(
    groups.map((g) => {
      const hit = LOOK[g].find((o) =>
        Object.entries(o.vars).every(([k, v]) => (saved[k] ?? LOOK[g][0].vars[k]) === v),
      );
      return [g, (hit ?? LOOK[g][0]).id];
    }),
  ) as Look;
}

export function setLook(look: Look) {
  const vars: Record<string, string> = {};
  for (const g of groups) {
    const chosen = LOOK[g].find((o) => o.id === look[g]);
    if (chosen && chosen !== LOOK[g][0]) Object.assign(vars, chosen.vars);
  }
  const root = document.documentElement.style;
  for (const g of groups) for (const k of Object.keys(LOOK[g][0].vars)) root.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
  try {
    if (Object.keys(vars).length) localStorage.setItem(LOOK_KEY, JSON.stringify(vars));
    else localStorage.removeItem(LOOK_KEY);
  } catch {}
}
