import { createFileRoute } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  currentLook,
  DEFAULT_LOOK,
  LOOK,
  type Look,
  type LookGroup,
  onThemeChange,
  setLook,
  setTheme,
  storedTheme,
  type ThemeChoice,
} from '~/components/shell/theme';
import { Button, Tabs } from '~/components/ui/primitives';
import { pushAppearance } from '~/lib/appearance';
import { listSearch } from '~/lib/data';

export const Route = createFileRoute('/_app/settings/appearance')({
  validateSearch: listSearch,
  head: () => ({ meta: [{ title: 'Appearance · Settings · seoagentmcp' }] }),
  component: AppearancePage,
});

const options = (g: LookGroup) => LOOK[g].map((o) => ({ value: o.id, label: o.label }));

function AppearancePage() {
  const [theme, setT] = useState<ThemeChoice>('system');
  const [look, setL] = useState<Look>(DEFAULT_LOOK);
  useEffect(() => {
    const read = () => {
      setT(storedTheme());
      setL(currentLook());
    };
    read();
    return onThemeChange(read);
  }, []);

  const pickTheme = (t: ThemeChoice) => {
    setTheme(t);
    setT(t);
    void pushAppearance();
  };
  const pick = (g: LookGroup) => (id: string) => {
    const next = { ...look, [g]: id };
    setLook(next);
    setL(next);
    void pushAppearance();
  };
  const isDefault =
    theme === 'system' &&
    Object.entries(DEFAULT_LOOK).every(([g, id]) => look[g as LookGroup] === id);

  return (
    <div className="sblock">
      <h2>Appearance</h2>
      <div className="muted">
        Applies right away and follows you to every browser you sign in from.
      </div>
      <div className="card">
        <Row title="Theme" sub="System follows your OS setting">
          <Tabs
            value={theme}
            items={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            onChange={pickTheme}
          />
        </Row>
        <Row title="Accent" sub="Links, focus, selection and the first chart series">
          <Swatches
            group="accent"
            value={look.accent}
            color={(v) => `oklch(0.62 0.16 ${v['--accent-h']})`}
            onChange={pick('accent')}
          />
        </Row>
        <Row title="Palette" sub="Tint of backgrounds, text and borders">
          <Swatches
            group="palette"
            value={look.palette}
            color={(v) => `oklch(0.6 ${Number(v['--tint-c']) * 5} ${v['--tint-h']})`}
            onChange={pick('palette')}
          />
        </Row>
        <Row title="Corners" sub="Radius of cards, buttons and inputs">
          <Tabs value={look.radius} items={options('radius')} onChange={pick('radius')} />
        </Row>
        <Row title="Font">
          <Tabs value={look.font} items={options('font')} onChange={pick('font')} />
        </Row>
        <Row title="Text size">
          <Tabs value={look.size} items={options('size')} onChange={pick('size')} />
        </Row>
      </div>
      <Button
        disabled={isDefault}
        onClick={() => {
          setLook(DEFAULT_LOOK);
          setL(DEFAULT_LOOK);
          pickTheme('system');
        }}
      >
        Reset to defaults
      </Button>
    </div>
  );
}

function Swatches({
  group,
  value,
  color,
  onChange,
}: {
  group: 'accent' | 'palette';
  value: string;
  color: (vars: Record<string, string>) => string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="swatches">
      {LOOK[group].map((o) => (
        <label key={o.id} title={o.label} style={{ background: color(o.vars) }}>
          <input
            type="radio"
            name={group}
            aria-label={o.label}
            checked={value === o.id}
            onChange={() => onChange(o.id)}
          />
          {value === o.id && <Check />}
        </label>
      ))}
    </div>
  );
}

function Row({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="row">
      <div className="grow">
        <b>{title}</b>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}
