import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  desxifrar,
  desxifrarText,
  ErrorXifratge,
  hashCerca,
  oblidarClausPerTests,
  xifrar,
  xifrarText,
} from '@/lib/crypto/xifratge';

describe('xifratge a l’aplicació (AES-256-GCM)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    oblidarClausPerTests();
  });

  it('xifra i desxifra amb el mateix context', () => {
    const xifrat = xifrarText('ES9121000418450200051332', 'persones.iban_enc:1');
    expect(xifrat).not.toBeNull();
    expect(xifrat?.includes(Buffer.from('ES9121'))).toBe(false);
    expect(desxifrarText(xifrat, 'persones.iban_enc:1')).toBe('ES9121000418450200051332');
  });

  it('respecta els valors buits', () => {
    expect(xifrarText(null, 'x')).toBeNull();
    expect(xifrarText(undefined, 'x')).toBeNull();
    expect(desxifrarText(null, 'x')).toBeNull();
    expect(hashCerca(null)).toBeNull();
  });

  it('fa servir un nonce nou cada vegada', () => {
    const a = xifrar(Buffer.from('igual'), 'c');
    const b = xifrar(Buffer.from('igual'), 'c');
    expect(a.equals(b)).toBe(false);
    expect(a[0]).toBe(1);
    expect(a.length).toBe(1 + 12 + 5 + 16);
  });

  it('no deixa desxifrar un valor copiat a una altra fila o columna', () => {
    const xifrat = xifrar(Buffer.from('12345678Z'), 'persones.nif_enc:A');
    expect(() => desxifrar(xifrat, 'persones.nif_enc:B')).toThrow(ErrorXifratge);
    expect(() => desxifrar(xifrat, 'persones.iban_enc:A')).toThrow(ErrorXifratge);
  });

  it('detecta qualsevol manipulació', () => {
    const xifrat = xifrar(Buffer.from('dada'), 'c');
    const tocat = Buffer.from(xifrat);
    tocat[14] ^= 1;
    expect(() => desxifrar(tocat, 'c')).toThrow(ErrorXifratge);
    expect(() => desxifrar(xifrat.subarray(0, 10), 'c')).toThrow(ErrorXifratge);
  });

  it('rebutja el format antic de pgcrypto', () => {
    expect(() => desxifrar(Buffer.from([0xc3, 0x0d, 0x04, 0x07, ...new Array(40).fill(0)]), 'c')).toThrow(
      /Format de dada xifrada desconegut/
    );
  });

  it('no desxifra amb una altra clau', () => {
    const xifrat = xifrar(Buffer.from('dada'), 'c');
    vi.stubEnv('DATA_ENCRYPTION_KEY', Buffer.alloc(32, 9).toString('base64'));
    oblidarClausPerTests();
    expect(() => desxifrar(xifrat, 'c')).toThrow(ErrorXifratge);
  });

  it('exigeix una clau de 32 bytes', () => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', '');
    oblidarClausPerTests();
    expect(() => xifrar(Buffer.from('x'), 'c')).toThrow(/no configurada/);

    vi.stubEnv('DATA_ENCRYPTION_KEY', Buffer.alloc(16, 1).toString('base64'));
    oblidarClausPerTests();
    expect(() => xifrar(Buffer.from('x'), 'c')).toThrow(/32 bytes/);
  });

  it('el hash de cerca és determinista i no revela el valor', () => {
    expect(hashCerca('12345678Z')).toBe(hashCerca('12345678Z'));
    expect(hashCerca('12345678Z')).not.toBe(hashCerca('87654321X'));
    expect(hashCerca('12345678Z')).toMatch(/^[0-9a-f]{64}$/);
  });
});
