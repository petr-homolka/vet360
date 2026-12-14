import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import type { AuthSession } from './auth.js';

export interface RouteContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  db: DatabaseSync;
  bus: EventBus;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  session: AuthSession | null;
}

export type RouteHandler = (ctx: RouteContext) => Promise<void> | void;

interface RouteEntry {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

export class ApiRouter {
  private routes: RouteEntry[] = [];

  add(method: string, routePath: string, handler: RouteHandler): void {
    const segments = routePath.split('/').filter(Boolean);
    this.routes.push({ method: method.toUpperCase(), segments, handler });
  }

  match(method: string, pathname: string): { handler: RouteHandler; params: Record<string, string> } | null {
    const reqSegs = pathname.split('/').filter(Boolean);
    const upper = method.toUpperCase();

    for (const route of this.routes) {
      if (route.method !== upper) continue;
      if (route.segments.length !== reqSegs.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < route.segments.length; i++) {
        const pattern = route.segments[i];
        const actual = decodeURIComponent(reqSegs[i]);
        if (pattern.startsWith(':')) {
          params[pattern.slice(1)] = actual;
        } else if (pattern !== actual) {
          ok = false;
          break;
        }
      }
      if (ok) return { handler: route.handler, params };
    }
    return null;
  }
}

export function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

export function requireAuth(ctx: RouteContext): AuthSession | null {
  if (!ctx.session) {
    sendJson(ctx.res, 401, { error: 'Uživatel není přihlášen.' });
    return null;
  }
  return ctx.session;
}

export function requireStaff(ctx: RouteContext): AuthSession | null {
  const s = requireAuth(ctx);
  if (!s) return null;
  if (s.role === 'client_portal') {
    sendJson(ctx.res, 403, { error: 'Přístup je povolen pouze personálu praxe.' });
    return null;
  }
  return s;
}

export function isPracticeAdminRole(role: string): boolean {
  return role === 'superadmin' || role === 'practice_admin' || role === 'vet_admin';
}

export function requireClinicalStaff(ctx: RouteContext): AuthSession | null {
  const s = requireAuth(ctx);
  if (!s) return null;
  if (
    s.role !== 'vet_admin' &&
    s.role !== 'practice_admin' &&
    s.role !== 'vet_doctor' &&
    s.role !== 'assistant' &&
    s.role !== 'superadmin'
  ) {
    sendJson(ctx.res, 403, { error: 'Nedostatečná oprávnění pro klinický zápis.' });
    return null;
  }
  return s;
}
