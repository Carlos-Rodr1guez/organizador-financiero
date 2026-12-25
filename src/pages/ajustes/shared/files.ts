/** Descarga y lectura de archivos locales (Blob + enlace temporal, File API). Sin red. */

/** Tamaño máximo de un archivo de copia de seguridad (64 MiB). */
export const MAX_BACKUP_FILE_BYTES = 64 * 1024 * 1024;
/** Tamaño máximo de un CSV de movimientos (16 MiB). */
export const MAX_CSV_FILE_BYTES = 16 * 1024 * 1024;

/** Error de lectura de archivo con mensaje apto para mostrar. */
export class FileReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileReadError';
  }
}

/** Guarda `content` como archivo en el dispositivo mediante un enlace temporal. */
export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  // El navegador necesita la URL viva hasta que empieza la descarga.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function readAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new FileReadError('No se pudo leer el archivo.'));
    };
    reader.onerror = () => reject(new FileReadError('No se pudo leer el archivo.'));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Lee un archivo de texto. Se interpreta como UTF-8 y, si no lo es (extractos
 * bancarios antiguos), como Windows-1252.
 * @throws FileReadError si el archivo está vacío, es demasiado grande o no se puede leer.
 */
export async function readTextFile(file: File, maxBytes: number): Promise<string> {
  if (file.size === 0) throw new FileReadError('El archivo está vacío.');
  if (file.size > maxBytes) {
    const megabytes = Math.floor(maxBytes / (1024 * 1024));
    throw new FileReadError(`El archivo es demasiado grande (máximo ${megabytes} MB).`);
  }
  const buffer = await readAsArrayBuffer(file);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder('windows-1252').decode(buffer);
    } catch {
      throw new FileReadError('No se pudo leer el archivo: su codificación no es compatible.');
    }
  }
}
