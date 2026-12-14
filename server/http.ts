import type { NextFunction, Request, Response } from 'express';
import type { Role } from './db.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Authed extends Request {
  role: Role;
}

export const roleOf = (req: Request): Role => (req as Authed).role;

/** Permiso verificado en el servidor: el cliente no puede elegir su rol. */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!roles.includes(roleOf(req))) return next(new HttpError(403, 'Tu acceso no permite esta acción.'));
    next();
  };
}

/** Evento que se reenvía a las pantallas abiertas por SSE. */
export type LiveEvent =
  | { type: 'contribution.created'; area: string }
  | { type: 'contributions.changed' }
  | { type: 'catalog.changed' };
