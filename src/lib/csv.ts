/**
 * Excel i LibreOffice executen com a fórmula una cel·la que comença per `=`, `+`, `-` o `@`:
 * un nom com `=HYPERLINK(...)` podria enviar dades a fora en obrir l'export. Un apòstrof al
 * davant fa que es mostri com a text. Els nombres i els telèfons (`-12.50`, `+34 600 11 22
 * 33`) es deixen tal com són.
 */
export function textSegurCsv(text: string): string {
  if (!/^[=+\-@\t\r]/.test(text) || /^[+-][\d\s.,]+$/.test(text)) return text;
  return `'${text}`;
}
