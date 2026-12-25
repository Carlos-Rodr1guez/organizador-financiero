import type { ISODate } from '@/domain/types';
import { Input, type InputProps } from './Field';

export interface DateInputProps
  extends Omit<InputProps, 'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max' | 'numeric'> {
  /** Fecha `YYYY-MM-DD`, o `''` si está vacía. */
  value: ISODate | '';
  /** Recibe `YYYY-MM-DD`, o `''` si se borra o la fecha está incompleta. */
  onChange: (value: ISODate | '') => void;
  /** Fecha mínima `YYYY-MM-DD`. */
  min?: ISODate;
  /** Fecha máxima `YYYY-MM-DD`. */
  max?: ISODate;
}

/**
 * Campo de fecha nativo (calendario del sistema en móvil, teclado en
 * escritorio). Trabaja siempre con strings `YYYY-MM-DD`: nunca con `Date`.
 */
export function DateInput({ value, onChange, min, max, ...rest }: DateInputProps) {
  return (
    <Input
      {...rest}
      type="date"
      value={value}
      min={min}
      max={max ?? '9999-12-31'}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}
