import { describe, expect, it } from 'vitest';
import { textSegurCsv } from '@/lib/csv';
import { dateStringSchema } from '@/lib/validations/common';

describe('textSegurCsv', () => {
  it.each(['=1+1', '@SUM(A1)', '-cmd', '+A1', "-2+3+cmd|' /C calc'!A0", '\t=1'])('neutralitza %j', (text) => {
    expect(textSegurCsv(text)).toBe(`'${text}`);
  });

  it.each(['', 'Marta', '-12.50', '+34 600 11 22 33', 'a=b', '2026-01-01'])('deixa igual %j', (text) => {
    expect(textSegurCsv(text)).toBe(text);
  });
});

describe('dateStringSchema', () => {
  it.each(['2026-01-31', '2028-02-29'])('accepta %s', (data) => {
    expect(dateStringSchema.parse(data)).toBe(data);
  });

  it.each(['2026-02-29', '2026-13-01', '2026-04-31', '2026-00-10', '31/01/2026', ''])('rebutja %j', (data) => {
    const resultat = dateStringSchema.safeParse(data);
    expect(resultat.success).toBe(false);
    // Un sol missatge per camp, sigui el format o el calendari.
    expect(resultat.error?.issues).toHaveLength(1);
  });
});
