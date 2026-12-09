import type { Tuning } from '@seoagentmcp/contracts';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { saveTuning } from '~/lib/tuning';

/** A number box where empty means "inherit": the placeholder shows what applies then. */
export function Num({
  id,
  value,
  fallback,
  onChange,
}: {
  id: string;
  value: number | undefined;
  fallback: number;
  onChange: (v: number | undefined) => void;
}) {
  const [text, setText] = useState(show(value));
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    const blankIsFallback = !text.trim() && value === fallback;
    if (parse(text) !== value && !blankIsFallback) setText(show(value));
  }
  return (
    <input
      id={id}
      className="field w-28 text-right mono"
      inputMode="decimal"
      placeholder={String(fallback)}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parse(e.target.value);
        if (n === undefined || Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

const show = (v: number | undefined) => (v === undefined ? '' : String(v));
const parse = (text: string) => (text.trim() ? Number(text.replace(',', '.')) : undefined);

export function useSave() {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: boolean; done?: boolean; error?: string }>({});
  const save = async (t: Tuning) => {
    setState({ busy: true });
    try {
      await saveTuning({ data: t });
      await router.invalidate();
      setState({ done: true });
    } catch (err) {
      setState({ error: err instanceof Error ? err.message : String(err) });
    }
  };
  return { ...state, save };
}
