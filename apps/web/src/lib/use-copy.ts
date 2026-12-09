import { useEffect, useState } from 'react';

/** Copies text to the clipboard; `copied` stays true for 2 s so a button can say "Copied". */
export function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // clipboard blocked (permissions, insecure context): the text stays visible to select by hand
    }
  };
  return [copied, copy] as const;
}
