import { getRequestHeader, getRequestUrl } from '@tanstack/react-start/server';

// API keys, OAuth grants and the owner session live only in the db mode; the fixtures mode has no
// tables. The browser's origin and cookie go along, so the api worker sees the owner's session
// under its real cookie name and issues OAuth `iss` for the public host.
export const forward = async (path: string, init: RequestInit = {}) => {
  const { env } = await import('cloudflare:workers');
  if (env.DATA_SOURCE !== 'db') throw new Error('This screen needs DATA_SOURCE=db');
  const headers = new Headers(init.headers);
  const cookie = getRequestHeader('cookie');
  if (cookie) headers.set('cookie', cookie);
  const { http } = await import('@seoagentmcp/api');
  return http.fetch(new Request(`${getRequestUrl().origin}/api${path}`, { ...init, headers }), env);
};

export const api = async (path: string, init?: RequestInit) => {
  const res = await forward(path, init);
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} /api${path}: ${res.status}`);
  return res;
};
