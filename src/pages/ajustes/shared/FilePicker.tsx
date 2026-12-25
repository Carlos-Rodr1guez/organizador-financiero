import { useRef } from 'react';
import { FileUp } from 'lucide-react';
import { Button } from '@/ui';
import './shared.css';

interface FilePickerProps {
  /** Texto del botón: «Elegir archivo…». */
  label: string;
  /** Tipos admitidos, como en `<input accept>`: `.json,application/json`. */
  accept: string;
  onFile: (file: File) => void;
  /** Nombre del archivo ya elegido, para mostrarlo junto al botón. */
  fileName?: string | null;
  disabled?: boolean;
  loading?: boolean;
  /** Marca el botón como foco inicial del diálogo. */
  autoFocus?: boolean;
}

/**
 * Selector de archivo local: un botón del sistema de diseño que abre el
 * selector nativo (File API). El archivo no sale del dispositivo.
 */
export function FilePicker({
  label,
  accept,
  onFile,
  fileName,
  disabled = false,
  loading = false,
  autoFocus = false,
}: FilePickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="ajustes-file">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // Se vacía para poder volver a elegir el mismo archivo.
          event.currentTarget.value = '';
          if (file) onFile(file);
        }}
      />
      <Button
        iconLeft={<FileUp aria-hidden="true" />}
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        loading={loading}
        {...(autoFocus ? { 'data-autofocus': '' } : {})}
      >
        {label}
      </Button>
      <p className="ajustes-file__name" aria-live="polite">
        {fileName ? (
          <>
            <span className="sr-only">Archivo elegido: </span>
            {fileName}
          </>
        ) : (
          'Ningún archivo elegido'
        )}
      </p>
    </div>
  );
}
