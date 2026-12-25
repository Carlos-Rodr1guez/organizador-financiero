/**
 * Servicio de ajustes, tipos de cambio y almacenamiento.
 * CONTRATO: firmas estables; ver docs/CONTRATO.md.
 *
 * Tipos de cambio: `Settings.exchangeRates[moneda]` es un STRING DECIMAL
 * («1 unidad de la moneda = N unidades de la moneda base»), validado y
 * normalizado con `normalizeRate` de `lib/money`. Son manuales: la app nunca
 * consulta la red. Se aplican tal cual a todo el historial (no hay tipos de
 * cambio históricos).
 */
import { db, resetDatabase } from '@/db/db';
import { canonicalLocale } from '@/domain/constants';
import { SETTINGS_ID, nowIso } from '@/domain/types';
import { RATE_DECIMALS, divRoundHalfEven, normalizeRate, parseRate } from '@/lib/money';
import { fail, readSettings, requireCurrency } from './_shared';
import type {
  CurrencyCode,
  ExchangeRates,
  RateString,
  Settings,
  ThemePreference,
} from '@/domain/types';

/** Campos editables directamente. Moneda base y tipos de cambio tienen funciones propias. */
export interface SettingsPatch {
  /** Etiqueta BCP 47 que `Intl` acepte. */
  locale?: string;
  theme?: ThemePreference;
  onboardingDone?: boolean;
}

export interface StorageStatus {
  /** `false` si el navegador no ofrece `navigator.storage`. */
  supported: boolean;
  /** `true` si el navegador garantiza no borrar los datos por falta de espacio. */
  persisted: boolean;
  /** Bytes usados por la app (aproximado); `null` si no se sabe. */
  usage: number | null;
  /** Cuota disponible en bytes (aproximado); `null` si no se sabe. */
  quota: number | null;
}

const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];

/** Aplica un cambio a la fila de ajustes dentro de una transacción `rw`. */
async function mutateSettings(change: (current: Settings) => Settings): Promise<Settings> {
  return db.transaction('rw', db.settings, async () => {
    const next: Settings = { ...change(await readSettings()), id: SETTINGS_ID, updatedAt: nowIso() };
    await db.settings.put(next);
    return next;
  });
}

function requireRate(value: unknown, currency: string): RateString {
  const normalized = typeof value === 'string' ? normalizeRate(value) : null;
  if (normalized === null) {
    fail(
      'VALIDATION',
      `El tipo de cambio de ${currency} no es válido: debe ser un número mayor que cero con un máximo de ${RATE_DECIMALS} decimales.`,
      { field: 'rate' },
    );
  }
  return normalized;
}

/** Tipo de cambio escalado ×10^8 → string canónico, o `null` si queda en 0. */
function scaledToRate(scaled: bigint): RateString | null {
  if (scaled <= 0n) return null;
  const digits = scaled.toString().padStart(RATE_DECIMALS + 1, '0');
  return normalizeRate(`${digits.slice(0, -RATE_DECIMALS)}.${digits.slice(-RATE_DECIMALS)}`);
}

/**
 * Ajustes actuales. SOLO LECTURA (apta para `useLiveQuery`): si por algún
 * motivo la fila no existe devuelve los valores por defecto sin escribirlos.
 */
export async function getSettings(): Promise<Settings> {
  return readSettings();
}

/** @throws DomainError `VALIDATION` (locale o tema inválidos). */
export async function updateSettings(patch: SettingsPatch): Promise<Settings> {
  const changes: SettingsPatch = {};
  if (patch.locale !== undefined) {
    const canonical = canonicalLocale(patch.locale);
    if (canonical === null) {
      fail('VALIDATION', 'El formato regional no es válido.', { field: 'locale' });
    }
    changes.locale = canonical;
  }
  if (patch.theme !== undefined) {
    if (!THEMES.includes(patch.theme)) fail('VALIDATION', 'El tema no es válido.', { field: 'theme' });
    changes.theme = patch.theme;
  }
  if (patch.onboardingDone !== undefined) {
    if (typeof patch.onboardingDone !== 'boolean') {
      fail('VALIDATION', 'El valor no es válido.', { field: 'onboardingDone' });
    }
    changes.onboardingDone = patch.onboardingDone;
  }
  return mutateSettings((current) => ({ ...current, ...changes }));
}

/**
 * Guarda el tipo de cambio de una moneda hacia la base (se normaliza:
 * `"3,750"` → `"3.75"`).
 * @throws DomainError `VALIDATION` (moneda inválida, es la propia moneda base,
 *   o el tipo no es un decimal > 0 con ≤ 8 decimales).
 */
export async function setExchangeRate(currency: CurrencyCode, rate: RateString): Promise<Settings> {
  const code = requireCurrency(currency);
  const normalized = requireRate(rate, code);
  return mutateSettings((current) => {
    if (code === current.baseCurrency) {
      fail('VALIDATION', `${code} es tu moneda base: no necesita tipo de cambio.`, { field: 'currency' });
    }
    return { ...current, exchangeRates: { ...current.exchangeRates, [code]: normalized } };
  });
}

/** Quita el tipo de cambio de una moneda. No falla si no existía. */
export async function removeExchangeRate(currency: CurrencyCode): Promise<Settings> {
  return mutateSettings((current) => {
    const exchangeRates = { ...current.exchangeRates };
    delete exchangeRates[currency];
    return { ...current, exchangeRates };
  });
}

/**
 * Cambia la moneda base y REEMPLAZA los tipos de cambio por `rates`
 * (expresados hacia la nueva base). Si `rates` se omite, se derivan de los
 * actuales cuando existe el tipo de la nueva base (tasa_nueva(X) = tasa(X) ÷
 * tasa(nuevaBase), 8 decimales, half-even; la base antigua pasa a valer
 * 1 ÷ tasa(nuevaBase)); si no existe, quedan vacíos. Los importes de
 * presupuestos NO se convierten. Atómico.
 * Si la moneda ya es la base y no se pasan `rates`, no cambia nada.
 * @throws DomainError `VALIDATION` (moneda o algún tipo inválidos).
 */
export async function setBaseCurrency(currency: CurrencyCode, rates?: ExchangeRates): Promise<Settings> {
  const code = requireCurrency(currency);
  let explicit: ExchangeRates | undefined;
  if (rates !== undefined) {
    explicit = {};
    for (const [rateCurrency, rate] of Object.entries(rates)) {
      const rateCode = requireCurrency(rateCurrency, 'rates');
      const normalized = requireRate(rate, rateCode);
      if (rateCode !== code) explicit[rateCode] = normalized;
    }
  }
  return mutateSettings((current) => {
    if (explicit) return { ...current, baseCurrency: code, exchangeRates: explicit };
    if (code === current.baseCurrency) return current;
    const exchangeRates: ExchangeRates = {};
    const pivotRaw = current.exchangeRates[code];
    const pivot = pivotRaw === undefined ? null : parseRate(pivotRaw);
    if (pivot !== null) {
      const scale = 10n ** BigInt(RATE_DECIMALS);
      const oldBase = scaledToRate(divRoundHalfEven(scale * scale, pivot));
      if (oldBase !== null) exchangeRates[current.baseCurrency] = oldBase;
      for (const [other, raw] of Object.entries(current.exchangeRates)) {
        if (other === code || other === current.baseCurrency) continue;
        const scaled = parseRate(raw);
        if (scaled === null) continue;
        const derived = scaledToRate(divRoundHalfEven(scaled * scale, pivot));
        if (derived !== null) exchangeRates[other] = derived;
      }
    }
    return { ...current, baseCurrency: code, exchangeRates };
  });
}

/** Monedas en uso (cuentas, metas y deudas), sin duplicados, con la base primero. */
export async function listUsedCurrencies(): Promise<CurrencyCode[]> {
  const settings = await readSettings();
  const used = new Set<CurrencyCode>();
  await db.accounts.each((account) => void used.add(account.currency));
  await db.goals.each((goal) => void used.add(goal.currency));
  await db.debts.each((debt) => void used.add(debt.currency));
  used.delete(settings.baseCurrency);
  return [settings.baseCurrency, ...[...used].sort()];
}

/** Monedas en uso, distintas de la base, que no tienen tipo de cambio válido. */
export async function listMissingRates(): Promise<CurrencyCode[]> {
  const settings = await readSettings();
  const used = await listUsedCurrencies();
  return used.filter((currency) => {
    if (currency === settings.baseCurrency) return false;
    const raw = settings.exchangeRates[currency];
    return raw === undefined || parseRate(raw) === null;
  });
}

/** Marca el primer uso como completado (`onboardingDone = true`). */
export async function completeOnboarding(): Promise<Settings> {
  return mutateSettings((current) => ({ ...current, onboardingDone: true }));
}

/** Prefijo de todas las claves que la app guarda en `localStorage`. */
export const LOCAL_STORAGE_PREFIX = 'organizador-financiero:';

/**
 * Borra de `localStorage` las preferencias de este dispositivo (tema aplicado
 * al arrancar, última cuenta usada…). Con `only` borra solo esas claves (sin
 * el prefijo). Nunca lanza: sin almacenamiento disponible no hay nada que borrar.
 */
export function clearLocalPreferences(only?: readonly string[]): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key === null || !key.startsWith(LOCAL_STORAGE_PREFIX)) continue;
      if (only === undefined || only.includes(key.slice(LOCAL_STORAGE_PREFIX.length))) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Almacenamiento bloqueado (modo privado, políticas): no hay nada que limpiar.
  }
}

/**
 * Borra TODOS los datos y deja la app como recién instalada (ajustes y
 * categorías por defecto), incluidas las preferencias guardadas en
 * `localStorage`. La base se restablece de forma atómica (`resetDatabase`).
 * Irreversible.
 */
export async function wipeAllData(): Promise<void> {
  await resetDatabase();
  clearLocalPreferences();
}

function storageManager(): StorageManager | null {
  return typeof navigator !== 'undefined' && navigator.storage ? navigator.storage : null;
}

/**
 * Pide al navegador almacenamiento persistente (`navigator.storage.persist`).
 * @returns `true` si quedó concedido; `false` si se denegó o no hay soporte. Nunca lanza.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = storageManager();
    if (!storage || typeof storage.persist !== 'function') return false;
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

/** Estado del almacenamiento (`navigator.storage.persisted` + `estimate`). Nunca lanza. */
export async function getStorageStatus(): Promise<StorageStatus> {
  const unsupported: StorageStatus = { supported: false, persisted: false, usage: null, quota: null };
  try {
    const storage = storageManager();
    if (!storage) return unsupported;
    const persisted = typeof storage.persisted === 'function' ? await storage.persisted() : false;
    const estimate = typeof storage.estimate === 'function' ? await storage.estimate() : {};
    return {
      supported: true,
      persisted,
      usage: typeof estimate.usage === 'number' ? estimate.usage : null,
      quota: typeof estimate.quota === 'number' ? estimate.quota : null,
    };
  } catch {
    return unsupported;
  }
}
