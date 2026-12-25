/**
 * Normalización de texto: funciones puras compartidas por los servicios.
 */

/** Minúsculas, sin tildes ni diacríticos y sin espacios extremos (para comparar y buscar). */
export function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** `true` si dos nombres son iguales sin distinguir mayúsculas ni tildes. */
export function sameName(a: string, b: string): boolean {
  return foldText(a) === foldText(b);
}

export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 40;
export const MAX_NOTE_LENGTH = 280;

/**
 * Etiquetas normalizadas: sin espacios extremos, en minúsculas, sin vacías ni
 * duplicadas, conservando el orden de aparición. No aplica límites.
 */
export function normalizeTagList(tags: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  for (const raw of tags ?? []) {
    const tag = raw.trim().toLowerCase().replace(/\s+/g, ' ');
    if (tag !== '') seen.add(tag);
  }
  return [...seen];
}

/** Nota recortada: sin espacios extremos y como máximo `MAX_NOTE_LENGTH` caracteres. */
export function normalizeNote(note: string | undefined): string {
  return (note ?? '').trim().slice(0, MAX_NOTE_LENGTH).trimEnd();
}
