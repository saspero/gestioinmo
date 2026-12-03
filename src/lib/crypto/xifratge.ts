// Xifratge de camps sensibles i documents a l'aplicació (docs/db-schema.md §7.1).
//
// Es xifra aquí, abans d'enviar res a la base de dades, perquè la connexió amb Supabase
// encara no fa servir un intercanvi de claus postquàntic: si la clau o les dades en
// clar hi viatgessin, algú que enregistrés el trànsit avui les podria llegir el dia que
// hi hagi ordinadors quàntics prou grans ("harvest now, decrypt later"). Així, la clau
// no surt mai del servidor de l'aplicació i a la base de dades només hi arriba AES-256.
//
// Format de cada valor xifrat: [versió 1 byte][nonce 12 bytes][xifrat][etiqueta 16 bytes].
// AES-256-GCM detecta qualsevol manipulació. El `context` (taula, columna i fila) va com
// a dades autenticades: un valor copiat a una altra fila o columna no es pot desxifrar.

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

const VERSIO = 1;
const MIDA_NONCE = 12;
const MIDA_ETIQUETA = 16;
const MIDA_CLAU = 32;

interface Claus {
  xifratge: Buffer;
  cerca: Buffer;
}

let claus: Claus | undefined;

/** Error de configuració o de dades xifrades malmeses. No inclou mai la clau ni el valor. */
export class ErrorXifratge extends Error {
  constructor(missatge: string) {
    super(missatge);
    this.name = 'ErrorXifratge';
  }
}

function obtenirClaus(): Claus {
  if (!claus) {
    const valor = process.env.DATA_ENCRYPTION_KEY;
    if (!valor) {
      throw new ErrorXifratge('DATA_ENCRYPTION_KEY no configurada.');
    }
    const mestra = Buffer.from(valor, 'base64');
    if (mestra.length !== MIDA_CLAU) {
      throw new ErrorXifratge('DATA_ENCRYPTION_KEY ha de ser de 32 bytes en base64.');
    }
    // Claus separades per a xifrar i per a l'índex de cerca, derivades amb HKDF-SHA256.
    const derivar = (info: string): Buffer =>
      Buffer.from(hkdfSync('sha256', mestra, Buffer.alloc(0), info, MIDA_CLAU));
    claus = { xifratge: derivar('gestinmo/xifratge/v1'), cerca: derivar('gestinmo/cerca/v1') };
  }
  return claus;
}

/** Només per a les proves: oblida les claus derivades perquè es tornin a llegir de l'entorn. */
export function oblidarClausPerTests(): void {
  claus = undefined;
}

export function xifrar(dades: Buffer, context: string): Buffer {
  const nonce = randomBytes(MIDA_NONCE);
  const cipher = createCipheriv('aes-256-gcm', obtenirClaus().xifratge, nonce);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const xifrat = Buffer.concat([cipher.update(dades), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSIO]), nonce, xifrat, cipher.getAuthTag()]);
}

export function desxifrar(valor: Buffer, context: string): Buffer {
  if (valor.length < 1 + MIDA_NONCE + MIDA_ETIQUETA || valor[0] !== VERSIO) {
    throw new ErrorXifratge('Format de dada xifrada desconegut.');
  }
  const nonce = valor.subarray(1, 1 + MIDA_NONCE);
  const etiqueta = valor.subarray(valor.length - MIDA_ETIQUETA);
  const xifrat = valor.subarray(1 + MIDA_NONCE, valor.length - MIDA_ETIQUETA);
  const decipher = createDecipheriv('aes-256-gcm', obtenirClaus().xifratge, nonce);
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(etiqueta);
  try {
    return Buffer.concat([decipher.update(xifrat), decipher.final()]);
  } catch {
    throw new ErrorXifratge("No s'ha pogut desxifrar: la clau no és la correcta o la dada s'ha manipulat.");
  }
}

export function xifrarText(text: string | null | undefined, context: string): Buffer | null {
  return text == null ? null : xifrar(Buffer.from(text, 'utf8'), context);
}

export function desxifrarText(valor: Buffer | null, context: string): string | null {
  return valor == null ? null : desxifrar(valor, context).toString('utf8');
}

/** HMAC-SHA256 determinista per buscar o exigir unicitat sense desxifrar (p. ex. el NIF). */
export function hashCerca(text: string | null | undefined): string | null {
  return text == null ? null : createHmac('sha256', obtenirClaus().cerca).update(text, 'utf8').digest('hex');
}
