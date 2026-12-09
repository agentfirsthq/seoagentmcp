import { useRouter } from '@tanstack/react-router';
import { CircleAlert, Inbox } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './ui/primitives';

/** Day 1 / nothing-matches state: dashed box, one line, optional action. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty flex flex-col items-center gap-2">
      <Inbox className="text-faint" />
      <div>{children}</div>
      {action}
    </div>
  );
}

export function Loading() {
  return (
    <div className="skel" role="status" aria-busy="true" aria-label="Loading">
      <div className="head">
        <span className="sk w-40 h-6" />
      </div>
      <div className="bar">
        <span className="sk w-24 h-6" />
        <span className="sk w-48 h-6" />
      </div>
      <div className="page">
        <div className="sk-table">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="sk-tr">
              <span className="sk w-6 h-6" />
              <span className="sk h-3.5" style={{ width: `${46 - ((i * 7) % 20)}%` }} />
              <span className="grow" />
              <span className="sk w-12 h-3.5" />
              <span className="sk w-12 h-3.5" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ErrorState({ error }: { error: unknown }) {
  const router = useRouter();
  const message = error instanceof Error ? error.message : 'Something went wrong';
  return (
    <div className="page pt-6">
      <div className="card flex items-center gap-3 px-4 py-3.5" role="alert">
        <CircleAlert className="text-danger" />
        <div className="flex-1">
          <b>Couldn’t load this page.</b> <span className="muted">{message}</span>
        </div>
        <Button size="sm" onClick={() => router.invalidate()}>
          Retry
        </Button>
      </div>
    </div>
  );
}
