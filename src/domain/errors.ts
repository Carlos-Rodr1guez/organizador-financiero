/**
 * Errores de dominio. Toda validación o regla de negocio incumplida en la capa
 * de servicios lanza `DomainError`; la interfaz decide el texto a mostrar a
 * partir de `code` (el `message` ya viene en español y es apto para mostrarse).
 */
export type DomainErrorCode =
  /** La entidad referida no existe. */
  | 'NOT_FOUND'
  /** Datos de entrada inválidos (campo vacío, importe ≤ 0, fecha mal formada…). */
  | 'VALIDATION'
  /** Viola una unicidad (nombre de categoría repetido, presupuesto duplicado…). */
  | 'DUPLICATE'
  /** No se puede borrar/cambiar porque tiene datos asociados. `details.usage` lo detalla. */
  | 'IN_USE'
  /** La operación exige la misma moneda y no coincide. */
  | 'CURRENCY_MISMATCH'
  /** Falta el tipo de cambio de una moneda. `details.currencies` las lista. */
  | 'MISSING_RATE'
  /** La entidad está archivada/cerrada y no admite la operación. */
  | 'ARCHIVED'
  /** El archivo de copia no es válido o no pasa el esquema. */
  | 'INVALID_BACKUP'
  /** La copia es de una versión de formato que esta app no sabe leer. */
  | 'UNSUPPORTED_VERSION'
  /** La copia está cifrada y no se dio contraseña. */
  | 'PASSWORD_REQUIRED'
  /** Contraseña incorrecta o datos cifrados corruptos. */
  | 'WRONG_PASSWORD'
  /** El CSV no se pudo analizar. */
  | 'CSV_PARSE'
  /** El navegador no ofrece la API necesaria (WebCrypto, StorageManager…). */
  | 'NOT_SUPPORTED';

export interface DomainErrorDetails {
  /** Campo de entrada culpable, si aplica. */
  field?: string;
  /** Recuento de registros asociados que impiden la operación. */
  usage?: Record<string, number>;
  /** Monedas sin tipo de cambio. */
  currencies?: string[];
  /** Problemas de validación (p. ej. rutas de zod). */
  issues?: string[];
}

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: DomainErrorDetails;

  constructor(code: DomainErrorCode, message: string, details: DomainErrorDetails = {}) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}

/** Guarda de tipo para distinguir errores de dominio de fallos inesperados. */
export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
