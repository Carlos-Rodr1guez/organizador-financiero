/**
 * Servicio de copias de seguridad (JSON versionado, cifrado opcional).
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * Formato en claro (`BackupFile`): JSON con `app`, `formatVersion`,
 * `exportedAt` y `data` (todas las tablas). Se valida con `backupFileSchema`.
 *
 * Formato cifrado (`EncryptedBackup`): sobre JSON con los parámetros y el
 * texto cifrado en base64. Cifrado con WebCrypto, sin dependencias:
 * - clave: PBKDF2-HMAC-SHA-256, `PBKDF2_ITERATIONS` iteraciones, sal aleatoria de 16 bytes;
 * - cifrado: AES-GCM de 256 bits, IV aleatorio de 12 bytes (nuevo en cada exportación);
 * - texto plano: el JSON en claro codificado en UTF-8.
 * La contraseña no se guarda en ningún sitio: si se pierde, la copia es irrecuperable.
 *
 * Nada de este módulo usa la red; el archivo lo descarga/abre la interfaz.
 */
import { allTables, db } from '@/db/db';
import { collectIntegrityIssues } from '@/domain/calc/integrity';
import { SETTINGS_ID, nowIso } from '@/domain/types';
import { todayISO } from '@/lib/dates';
import { parseRate } from '@/lib/money';
import { fail, readSettings } from './_shared';
import { clearLocalPreferences } from './settings';
import { z } from 'zod';
import {
  accountSchema,
  budgetSchema,
  categorySchema,
  debtSchema,
  goalContributionSchema,
  goalSchema,
  recurringRuleSchema,
  settingsSchema,
  transactionSchema,
} from '@/domain/schemas';
import type {
  Account,
  Budget,
  Category,
  Debt,
  Goal,
  GoalContribution,
  ISODateTime,
  RecurringRule,
  Settings,
  Transaction,
} from '@/domain/types';

export const BACKUP_APP_ID = 'organizador-financiero' as const;
/** Versión del formato de archivo. Se incrementa con cada cambio incompatible del modelo. */
export const BACKUP_FORMAT_VERSION = 1 as const;
/** Iteraciones de PBKDF2 para copias nuevas (las antiguas guardan las suyas en el sobre). */
export const PBKDF2_ITERATIONS = 600_000;
/** Longitud mínima de contraseña que acepta `serializeBackup`. */
export const MIN_BACKUP_PASSWORD_LENGTH = 8;

export interface BackupData {
  settings: Settings;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: Goal[];
  goalContributions: GoalContribution[];
  debts: Debt[];
  recurringRules: RecurringRule[];
}

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  exportedAt: ISODateTime;
  data: BackupData;
}

export interface EncryptedBackup {
  app: typeof BACKUP_APP_ID;
  encrypted: true;
  /** Versión del sobre de cifrado. */
  envelopeVersion: 1;
  kdf: 'PBKDF2';
  hash: 'SHA-256';
  iterations: number;
  cipher: 'AES-GCM';
  /** Base64 de 16 bytes. */
  salt: string;
  /** Base64 de 12 bytes. */
  iv: string;
  /** Base64 del JSON en claro cifrado (incluye la etiqueta de autenticación). */
  ciphertext: string;
}

export const backupDataSchema: z.ZodType<BackupData> = z.object({
  settings: settingsSchema,
  accounts: z.array(accountSchema),
  categories: z.array(categorySchema),
  transactions: z.array(transactionSchema),
  budgets: z.array(budgetSchema),
  goals: z.array(goalSchema),
  goalContributions: z.array(goalContributionSchema),
  debts: z.array(debtSchema),
  recurringRules: z.array(recurringRuleSchema),
});

export const backupFileSchema: z.ZodType<BackupFile> = z.object({
  app: z.literal(BACKUP_APP_ID),
  formatVersion: z.literal(BACKUP_FORMAT_VERSION),
  exportedAt: z.string(),
  data: backupDataSchema,
});

export const encryptedBackupSchema: z.ZodType<EncryptedBackup> = z.object({
  app: z.literal(BACKUP_APP_ID),
  encrypted: z.literal(true),
  envelopeVersion: z.literal(1),
  kdf: z.literal('PBKDF2'),
  hash: z.literal('SHA-256'),
  iterations: z.number().int().min(100_000).max(10_000_000),
  cipher: z.literal('AES-GCM'),
  salt: z.string().min(1),
  iv: z.string().min(1),
  ciphertext: z.string().min(1),
});

export type ImportMode = 'replace' | 'merge';

export type BackupTableName = Exclude<keyof BackupData, 'settings'>;

export interface ImportSummary {
  mode: ImportMode;
  /** Filas nuevas insertadas, por tabla. */
  added: Record<BackupTableName, number>;
  /** Filas existentes sobrescritas por la copia (solo `merge`), por tabla. */
  updated: Record<BackupTableName, number>;
  /** Filas de la copia descartadas (solo `merge`; p. ej. presupuesto duplicado por categoría+mes), por tabla. */
  skipped: Record<BackupTableName, number>;
  /** `true` si los ajustes de la copia sustituyeron a los actuales (siempre en `replace`, nunca en `merge`). */
  settingsReplaced: boolean;
}

/** Recuento de filas por tabla de una copia, para la vista previa antes de importar. */
export type BackupCounts = Record<BackupTableName, number>;

const TABLE_NAMES: readonly BackupTableName[] = [
  'accounts',
  'categories',
  'transactions',
  'budgets',
  'goals',
  'goalContributions',
  'debts',
  'recurringRules',
];
const MAX_ISSUES = 20;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function zeroCounts(): Record<BackupTableName, number> {
  return {
    accounts: 0,
    categories: 0,
    transactions: 0,
    budgets: 0,
    goals: 0,
    goalContributions: 0,
    debts: 0,
    recurringRules: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
}

function invalidBackup(message: string, issues: string[] = []): never {
  fail('INVALID_BACKUP', message, issues.length > 0 ? { issues: issues.slice(0, MAX_ISSUES) } : {});
}

/** Valida esquema e integridad referencial; devuelve la copia limpia (sin campos desconocidos). */
function validateBackup(candidate: unknown): BackupFile {
  const parsed = backupFileSchema.safeParse(candidate);
  if (!parsed.success) {
    invalidBackup(
      'El archivo no es una copia de seguridad válida: algunos datos no tienen el formato esperado.',
      parsed.error.issues.map((issue) => `${issue.path.join('.') || 'archivo'}: ${issue.message}`),
    );
  }
  const issues = collectIntegrityIssues(parsed.data.data);
  if (issues.length > 0) {
    invalidBackup(
      'La copia de seguridad está dañada: contiene datos incoherentes o que hacen referencia a otros que no existen.',
      issues,
    );
  }
  return parsed.data;
}

/** Lee todas las tablas. Debe ejecutarse dentro de una transacción para ser coherente. */
async function readAllData(): Promise<BackupData> {
  const [
    settings,
    accounts,
    categories,
    transactions,
    budgets,
    goals,
    goalContributions,
    debts,
    recurringRules,
  ] = await Promise.all([
    readSettings(),
    db.accounts.toArray(),
    db.categories.toArray(),
    db.transactions.toArray(),
    db.budgets.toArray(),
    db.goals.toArray(),
    db.goalContributions.toArray(),
    db.debts.toArray(),
    db.recurringRules.toArray(),
  ]);
  return {
    settings,
    accounts,
    categories,
    transactions,
    budgets,
    goals,
    goalContributions,
    debts,
    recurringRules,
  };
}

function requireSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof globalThis.crypto.getRandomValues !== 'function') {
    fail(
      'NOT_SUPPORTED',
      'Este navegador no permite cifrar aquí. Abre la app desde una dirección segura (https o localhost).',
    );
  }
  return subtle;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

async function deriveKey(
  subtle: SubtleCrypto,
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const material = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Lee todas las tablas en una transacción de solo lectura (instantánea
 * coherente) y devuelve la copia en claro. No modifica nada.
 */
export async function exportBackup(): Promise<BackupFile> {
  const data = await db.transaction('r', allTables(), async () => readAllData());
  return { app: BACKUP_APP_ID, formatVersion: BACKUP_FORMAT_VERSION, exportedAt: nowIso(), data };
}

/**
 * Convierte la copia a texto para guardarla en un archivo.
 * Sin contraseña: JSON en claro (indentado). Con contraseña: JSON del sobre cifrado.
 * @throws DomainError `VALIDATION` (contraseña más corta que `MIN_BACKUP_PASSWORD_LENGTH`) ·
 *   `NOT_SUPPORTED` (sin `crypto.subtle`, p. ej. contexto no seguro).
 */
export async function serializeBackup(backup: BackupFile, password?: string): Promise<string> {
  if (password === undefined) return JSON.stringify(backup, null, 2);
  return JSON.stringify(await encryptText(JSON.stringify(backup), password), null, 2);
}

/**
 * Exporta y serializa en un paso. NO escribe nada: `lastBackupAt` se guarda
 * aparte con `markBackupExported`, solo cuando la interfaz ha entregado el
 * archivo al navegador sin error. Es lo que usa el botón «Exportar copia».
 * @returns el contenido del archivo, un nombre sugerido
 *   (`organizador-financiero-YYYY-MM-DD.json` o `….cifrado.json`) y el
 *   instante de la exportación.
 * @throws DomainError `VALIDATION` · `NOT_SUPPORTED`.
 */
export async function createBackupFile(
  password?: string,
): Promise<{ filename: string; content: string; exportedAt: ISODateTime }> {
  const backup = await exportBackup();
  const content = await serializeBackup(backup, password);
  const suffix = password === undefined ? '' : '.cifrado';
  return {
    filename: `${BACKUP_APP_ID}-${todayISO()}${suffix}.json`,
    content,
    exportedAt: backup.exportedAt,
  };
}

/**
 * Anota en ajustes el momento de la última exportación (`lastBackupAt`). Se
 * llama después de que la descarga se haya iniciado sin error; la app no puede
 * saber si el archivo llegó a guardarse, por eso la interfaz habla de «última
 * exportación».
 * @throws DomainError `VALIDATION` (instante mal formado).
 */
export async function markBackupExported(exportedAt: ISODateTime): Promise<void> {
  if (typeof exportedAt !== 'string' || Number.isNaN(Date.parse(exportedAt))) {
    fail('VALIDATION', 'La fecha de la exportación no es válida.', { field: 'exportedAt' });
  }
  await db.transaction('rw', db.settings, async () => {
    const current = await readSettings();
    await db.settings.put({ ...current, id: SETTINGS_ID, lastBackupAt: exportedAt });
  });
}

/** `true` si el texto es un sobre cifrado de esta app (para pedir la contraseña antes de leer). Nunca lanza. */
export function isEncryptedBackup(text: string): boolean {
  if (typeof text !== 'string') return false;
  const parsed = tryParseJson(text);
  return isRecord(parsed) && parsed.app === BACKUP_APP_ID && parsed.encrypted === true;
}

/**
 * Lee y VALIDA el contenido de un archivo de copia (descifrándolo si hace
 * falta). No toca la base de datos. Además del esquema zod comprueba la
 * integridad referencial dentro de la copia.
 * @throws DomainError `INVALID_BACKUP` · `UNSUPPORTED_VERSION` · `PASSWORD_REQUIRED` ·
 *   `WRONG_PASSWORD` · `NOT_SUPPORTED`.
 */
export async function parseBackup(text: string, password?: string): Promise<BackupFile> {
  const notOurs = 'El archivo no es una copia de seguridad de esta aplicación.';
  if (typeof text !== 'string' || text.trim() === '') invalidBackup('El archivo está vacío.');
  let raw = tryParseJson(text);
  if (!isRecord(raw) || raw.app !== BACKUP_APP_ID) invalidBackup(notOurs);

  if (raw.encrypted === true) {
    const envelope = encryptedBackupSchema.safeParse(raw);
    if (!envelope.success) {
      invalidBackup('La copia cifrada está dañada: faltan datos del cifrado.');
    }
    if (password === undefined || password === '') {
      fail('PASSWORD_REQUIRED', 'Esta copia está cifrada: escribe su contraseña para abrirla.');
    }
    raw = tryParseJson(await decryptText(envelope.data, password));
    if (!isRecord(raw) || raw.app !== BACKUP_APP_ID || raw.encrypted === true) {
      invalidBackup('La copia cifrada no contiene una copia de seguridad válida.');
    }
  }

  const version = raw.formatVersion;
  if (typeof version === 'number' && version > BACKUP_FORMAT_VERSION) {
    fail(
      'UNSUPPORTED_VERSION',
      'Esta copia se creó con una versión más nueva de la aplicación. Actualiza la app para poder importarla.',
    );
  }
  if (version !== BACKUP_FORMAT_VERSION) {
    invalidBackup('El archivo no indica una versión de copia de seguridad reconocida.');
  }
  return validateBackup(raw);
}

/**
 * Filas de la copia que, al fusionar, sobrescribirían un campo protegido de
 * una fila local que ya tiene datos asociados. Son los mismos cambios que
 * `updateAccount`, `updateGoal`, `updateDebt` y `updateCategory` bloquean con
 * `IN_USE`. Debe ejecutarse dentro de la transacción de importación.
 */
async function findMergeConflicts(data: BackupData): Promise<string[]> {
  const conflicts: string[] = [];

  for (const incoming of data.accounts) {
    const local = await db.accounts.get(incoming.id);
    if (!local || local.currency === incoming.currency) continue;
    const [outgoing, incomingTransfers, goals, rules] = await Promise.all([
      db.transactions.where('accountId').equals(local.id).count(),
      db.transactions.where('toAccountId').equals(local.id).count(),
      db.goals.where('accountId').equals(local.id).count(),
      db.recurringRules
        .filter((rule) => rule.template.accountId === local.id || rule.template.toAccountId === local.id)
        .count(),
    ]);
    if (outgoing + incomingTransfers + goals + rules > 0) {
      conflicts.push(
        `cuentas: «${local.name}» está en ${local.currency} y en la copia en ${incoming.currency}; ya tiene movimientos, metas o recurrentes.`,
      );
    }
  }

  for (const incoming of data.goals) {
    const local = await db.goals.get(incoming.id);
    if (!local || local.currency === incoming.currency) continue;
    if ((await db.goalContributions.where('goalId').equals(local.id).count()) > 0) {
      conflicts.push(
        `metas: «${local.name}» está en ${local.currency} y en la copia en ${incoming.currency}; ya tiene aportes.`,
      );
    }
  }

  for (const incoming of data.debts) {
    const local = await db.debts.get(incoming.id);
    if (!local) continue;
    if (local.currency === incoming.currency && local.direction === incoming.direction) continue;
    if ((await db.transactions.where('debtId').equals(local.id).count()) > 0) {
      conflicts.push(
        `deudas: «${local.name}» cambia de moneda o de sentido en la copia y ya tiene movimientos.`,
      );
    }
  }

  for (const incoming of data.categories) {
    const local = await db.categories.get(incoming.id);
    if (!local || local.kind === incoming.kind) continue;
    const [transactions, budgets, rules] = await Promise.all([
      db.transactions.where('categoryId').equals(local.id).count(),
      db.budgets.where('categoryId').equals(local.id).count(),
      db.recurringRules.filter((rule) => rule.template.categoryId === local.id).count(),
    ]);
    if (transactions + budgets + rules > 0) {
      conflicts.push(
        `categorías: «${local.name}» cambia de tipo (ingreso/gasto) en la copia y ya tiene movimientos, presupuestos o recurrentes.`,
      );
    }
  }

  return conflicts;
}

/** Recuento de filas por tabla de una copia ya validada. Función pura. */
export function countBackupRows(backup: BackupFile): BackupCounts {
  const counts = zeroCounts();
  for (const name of TABLE_NAMES) counts[name] = backup.data[name].length;
  return counts;
}

/**
 * Importa una copia. Vuelve a validarla ENTERA antes de escribir y escribe en
 * una única transacción `rw` sobre todas las tablas; si algo falla no cambia nada.
 *
 * - `replace`: borra todo lo actual y deja exactamente el contenido de la
 *   copia, ajustes incluidos (se conserva `onboardingDone = true`).
 * - `merge`: conserva lo actual y añade lo de la copia. Por cada fila, si su
 *   `id` ya existe se SOBRESCRIBE con la de la copia; si no, se inserta. Un
 *   presupuesto cuyo par categoría+mes ya exista con otro `id` se descarta.
 *   Los ajustes actuales no se tocan, salvo los tipos de cambio que falten
 *   (se añaden solo si la moneda base coincide). Antes de escribir se rechaza
 *   la copia si sobrescribiría un campo protegido de una fila que ya tiene
 *   datos (moneda de una cuenta, meta o deuda; sentido de una deuda; tipo de
 *   una categoría): los servicios no permiten ese cambio y reinterpretaría el
 *   historial. Tras fusionar se comprueba la integridad del conjunto
 *   resultante (referencias, nombres únicos…); si no cuadra, se revierte todo.
 * @throws DomainError `INVALID_BACKUP` (la copia no pasa la validación) · `VALIDATION` (modo desconocido).
 */
export async function importBackup(backup: BackupFile, mode: ImportMode): Promise<ImportSummary> {
  if (mode !== 'replace' && mode !== 'merge') {
    fail('VALIDATION', 'El modo de importación no es válido.', { field: 'mode' });
  }
  const { data } = validateBackup(backup);
  const summary: ImportSummary = {
    mode,
    added: zeroCounts(),
    updated: zeroCounts(),
    skipped: zeroCounts(),
    settingsReplaced: mode === 'replace',
  };

  await runImport(data, mode, summary);
  // Tras sustituirlo todo, la «última cuenta usada» de este dispositivo ya no existe.
  if (mode === 'replace') clearLocalPreferences(['ultima-cuenta']);
  return summary;
}

async function runImport(data: BackupData, mode: ImportMode, summary: ImportSummary): Promise<void> {
  await db.transaction('rw', allTables(), async () => {
    if (mode === 'replace') {
      await Promise.all(allTables().map((table) => table.clear()));
      await db.settings.put({ ...data.settings, id: SETTINGS_ID, onboardingDone: true });
      for (const name of TABLE_NAMES) {
        await db.table(name).bulkAdd(data[name]);
        summary.added[name] = data[name].length;
      }
      return;
    }

    const conflicts = await findMergeConflicts(data);
    if (conflicts.length > 0) {
      invalidBackup(
        'La copia no se puede fusionar: cambiaría datos de los que ya dependen tus movimientos. No se ha cambiado nada.',
        conflicts,
      );
    }

    for (const name of TABLE_NAMES) {
      if (name === 'budgets') continue;
      const table = db.table<{ id: string }, string>(name);
      const existing = new Set(await table.toCollection().primaryKeys());
      const rows: ReadonlyArray<{ id: string }> = data[name];
      for (const row of rows) {
        if (existing.has(row.id)) summary.updated[name] += 1;
        else summary.added[name] += 1;
      }
      await table.bulkPut(rows);
    }

    // Presupuestos: únicos por categoría+mes. Se descarta el de la copia si
    // ese par ya lo ocupa otro presupuesto distinto.
    const currentBudgets = await db.budgets.toArray();
    const idByKey = new Map(currentBudgets.map((b) => [`${b.categoryId}|${b.month}`, b.id]));
    const keyById = new Map(currentBudgets.map((b) => [b.id, `${b.categoryId}|${b.month}`]));
    for (const budget of data.budgets) {
      const key = `${budget.categoryId}|${budget.month}`;
      const owner = idByKey.get(key);
      if (owner !== undefined && owner !== budget.id) {
        summary.skipped.budgets += 1;
        continue;
      }
      const previousKey = keyById.get(budget.id);
      if (previousKey === undefined) summary.added.budgets += 1;
      else {
        summary.updated.budgets += 1;
        idByKey.delete(previousKey);
      }
      idByKey.set(key, budget.id);
      keyById.set(budget.id, key);
      await db.budgets.put(budget);
    }

    const settings = await readSettings();
    if (settings.baseCurrency === data.settings.baseCurrency) {
      const exchangeRates = { ...settings.exchangeRates };
      let changed = false;
      for (const [currency, rate] of Object.entries(data.settings.exchangeRates)) {
        const current = exchangeRates[currency];
        if (current !== undefined && parseRate(current) !== null) continue;
        exchangeRates[currency] = rate;
        changed = true;
      }
      if (changed) {
        await db.settings.put({ ...settings, id: SETTINGS_ID, exchangeRates, updatedAt: nowIso() });
      }
    }

    const issues = collectIntegrityIssues(await readAllData());
    if (issues.length > 0) {
      invalidBackup(
        'La copia no se puede fusionar con tus datos actuales porque el resultado quedaría incoherente (referencias rotas o nombres repetidos). No se ha cambiado nada.',
        issues,
      );
    }
  });
}

/**
 * Cifra un texto con contraseña y devuelve el sobre. Primitiva usada por
 * `serializeBackup`; exportada para poder probarla aislada.
 * @throws DomainError `VALIDATION` · `NOT_SUPPORTED`.
 */
export async function encryptText(plaintext: string, password: string): Promise<EncryptedBackup> {
  if (typeof password !== 'string' || password.length < MIN_BACKUP_PASSWORD_LENGTH) {
    fail(
      'VALIDATION',
      `La contraseña debe tener al menos ${MIN_BACKUP_PASSWORD_LENGTH} caracteres.`,
      { field: 'password' },
    );
  }
  const subtle = requireSubtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(subtle, password, salt, PBKDF2_ITERATIONS);
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return {
    app: BACKUP_APP_ID,
    encrypted: true,
    envelopeVersion: 1,
    kdf: 'PBKDF2',
    hash: 'SHA-256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-GCM',
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

/**
 * Descifra un sobre. AES-GCM autentica: contraseña errónea y datos manipulados
 * son indistinguibles y ambos dan `WRONG_PASSWORD`.
 * @throws DomainError `WRONG_PASSWORD` · `INVALID_BACKUP` (sobre mal formado) · `NOT_SUPPORTED`.
 */
export async function decryptText(envelope: EncryptedBackup, password: string): Promise<string> {
  const parsed = encryptedBackupSchema.safeParse(envelope);
  if (!parsed.success) invalidBackup('La copia cifrada está dañada: faltan datos del cifrado.');
  const salt = fromBase64(parsed.data.salt);
  const iv = fromBase64(parsed.data.iv);
  const ciphertext = fromBase64(parsed.data.ciphertext);
  if (!salt || !iv || !ciphertext || salt.length !== SALT_BYTES || iv.length !== IV_BYTES) {
    invalidBackup('La copia cifrada está dañada: los datos del cifrado no son válidos.');
  }
  if (typeof password !== 'string' || password === '') {
    fail('PASSWORD_REQUIRED', 'Esta copia está cifrada: escribe su contraseña para abrirla.');
  }
  const subtle = requireSubtle();
  try {
    const key = await deriveKey(subtle, password, salt, parsed.data.iterations);
    const plaintext = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return new TextDecoder('utf-8', { fatal: true }).decode(plaintext);
  } catch {
    fail(
      'WRONG_PASSWORD',
      'No se pudo abrir la copia: la contraseña no es correcta o el archivo está dañado.',
    );
  }
}
