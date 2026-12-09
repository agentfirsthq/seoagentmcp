/** Browser-side calls to better-auth under /api/auth, served by the api. */
async function post(url: string, body: object) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    url?: string;
    message?: string;
    error?: string;
  };
  if (!res.ok) throw new Error(json.message ?? json.error ?? `Sign-in failed (${res.status})`);
  return json;
}

export const authPost = (path: string, body: object = {}) => post(`/api/auth/${path}`, body);

async function google(path: string, next: string, errorNext: string, scopes?: string[]) {
  const { url } = await authPost(path, {
    provider: 'google',
    callbackURL: next,
    errorCallbackURL: errorNext,
    ...(scopes ? { scopes } : {}),
  });
  if (url) window.location.href = url;
}

export const signInWithGoogle = (next: string) => google('sign-in/social', next, '/signin');

/** Adds Google to the signed-in owner, under any Google email; `scopes` widen an existing grant. */
export const linkGoogle = (next: string, scopes?: string[]) =>
  google('link-social', next, next, scopes);

export async function signOut() {
  await authPost('sign-out');
  window.location.href = '/signin';
}
