import type { ReactNode } from 'react';
import { Wordmark } from '~/components/brand';

// Shared by signin and the onboarding steps. The `-` prefix keeps it out of the route tree.

const STEPS = ['Claim', 'Agent', 'Sites', 'Alerts'];
export type Step = 1 | 2 | 3 | 4 | 5;

export function Steps({ step }: { step: Step }) {
  return (
    <div className="steps">
      {STEPS.map((t, i) => (
        <span key={t} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : undefined}>
          <b>{i + 1 < step ? '✓' : i + 1}</b>
          {t}
        </span>
      ))}
    </div>
  );
}

export function OnbBox({
  step,
  narrow,
  children,
}: {
  step?: Step;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="connect onb">
      <div className={narrow ? 'box max-w-[420px]' : 'box'}>
        <Wordmark className="onb-logo" />
        {step && <Steps step={step} />}
        {children}
      </div>
    </div>
  );
}
