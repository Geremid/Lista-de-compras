import type { Area, Role } from './api.ts';

export const AREA_LABEL: Record<Area, string> = { cocina: 'Cocina', sala: 'Sala' };
export const ROLE_LABEL: Record<Role, string> = { ...AREA_LABEL, dueno: 'Panel de Compras' };
