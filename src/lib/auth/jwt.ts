// Únic fitxer del projecte que importa `jose` (CLAUDE.md, docs/agents/AGENT_AUTH.md §1).

import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import { logger } from '../logger';
import type { RolUsuari } from './rbac';

export interface JwtPayload {
  sub: string;
  tenant_id: string;
  rol: RolUsuari;
  jti: string;
  /** Present només quan l'usuari ha de canviar la contrasenya temporal abans de continuar. */
  canvi_contrasenya?: true;
  iat: number;
  exp: number;
}

const jwtPayloadSchema = z.object({
  sub: z.string().uuid(),
  tenant_id: z.string().uuid(),
  rol: z.enum(['admin', 'gestor', 'comptable']),
  jti: z.string().uuid(),
  canvi_contrasenya: z.literal(true).optional(),
  iat: z.number(),
  exp: z.number(),
});

// HS256 demana una clau d'almenys 256 bits (RFC 7518 §3.2): una de curta es pot endevinar.
const BYTES_MINIMS_SECRET = 32;

let cachedSecret: Uint8Array | undefined;

function getJwtSecret(): Uint8Array {
  if (!cachedSecret) {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET no configurat.');
    }
    cachedSecret = new TextEncoder().encode(secret);
    if (cachedSecret.length < BYTES_MINIMS_SECRET) {
      logger.error(`JWT_SECRET massa curt: cal que tingui almenys ${BYTES_MINIMS_SECRET} caràcters.`);
    }
  }
  return cachedSecret;
}

/**
 * L'expiració es calcula a partir de `tenants.jwt_expiracio_minuts` del tenant
 * corresponent (docs/db-schema.md §3.1), mai d'un valor fix global.
 */
export async function signToken(
  payload: Pick<JwtPayload, 'sub' | 'tenant_id' | 'rol' | 'jti' | 'canvi_contrasenya'>,
  expiracioMinuts: number
): Promise<string> {
  return new SignJWT({
    tenant_id: payload.tenant_id,
    rol: payload.rol,
    jti: payload.jti,
    ...(payload.canvi_contrasenya ? { canvi_contrasenya: true } : {}),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${expiracioMinuts}m`)
    .sign(getJwtSecret());
}

/**
 * Retorna `null` per a qualsevol token absent/invàlid/expirat/mal format — mai llança —
 * perquè el middleware i la resta del codi el puguin tractar com "no autenticat" sense
 * `try/catch` escampat (docs/agents/AGENT_AUTH.md §1).
 */
export async function verifyToken(token: string): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), { algorithms: ['HS256'] });
    const parsed = jwtPayloadSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Sessió d'un inquilí al portal (`src/lib/auth/portal.ts`). `sub` és `portal_accessos.id`. */
export interface PortalJwtPayload {
  sub: string;
  tenant_id: string;
  jti: string;
}

const portalJwtPayloadSchema = z.object({
  sub: z.string().uuid(),
  tenant_id: z.string().uuid(),
  rol: z.literal('llogater'),
  jti: z.string().uuid(),
});

export async function signPortalToken(payload: PortalJwtPayload, expiracioMinuts: number): Promise<string> {
  return new SignJWT({ tenant_id: payload.tenant_id, rol: 'llogater', jti: payload.jti })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${expiracioMinuts}m`)
    .sign(getJwtSecret());
}

/**
 * Com `verifyToken`, però només per a tokens del portal. El `rol` els separa: cadascuna de
 * les dues funcions rebutja els tokens de l'altra, encara que la signatura sigui bona.
 */
export async function verifyPortalToken(token: string): Promise<PortalJwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), { algorithms: ['HS256'] });
    const parsed = portalJwtPayloadSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Renovació lliscant: un token es renova quan n'ha passat més de la meitat de la vida.
 * Abans no cal, i així una sessió activa no escriu a la BD a cada clic.
 */
export function necessitaRenovacio(payload: Pick<JwtPayload, 'iat' | 'exp'>, araMs: number = Date.now()): boolean {
  const ara = Math.floor(araMs / 1000);
  return ara < payload.exp && payload.exp - ara < (payload.exp - payload.iat) / 2;
}
