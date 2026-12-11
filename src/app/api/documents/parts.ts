// Trossos dels fitxers, compartit per `/api/documents` i `/api/portal/documents`.

import { NextResponse, type NextRequest } from 'next/server';
import { MIDA_PART_DOCUMENT } from '../../../lib/validations/documents';

/** Número de tros de la URL, o `null` si no ho és. */
export function indexPart(idx: string): number | null {
  return /^\d{1,4}$/.test(idx) ? Number(idx) : null;
}

/** Cos de la petició, o `null` si ja s'anuncia massa gran (es rebutja abans de llegir-lo). */
export async function llegirCosPart(request: NextRequest): Promise<Buffer | null> {
  if (Number(request.headers.get('content-length') ?? '0') > MIDA_PART_DOCUMENT) return null;
  return Buffer.from(await request.arrayBuffer());
}

export function respostaPart(dades: Buffer): NextResponse {
  return new NextResponse(new Uint8Array(dades), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
