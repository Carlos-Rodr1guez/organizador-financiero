import {
  createContext,
  useContext,
  useId,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from './cx';
import './Field.css';

interface FieldContextValue {
  controlId: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

interface ControlA11yProps {
  id?: string | undefined;
  required?: boolean | undefined;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling' | undefined;
}

/**
 * Atributos de accesibilidad para un control dentro de `<Field>`: enlaza el
 * `id` con la etiqueta, y la ayuda/el error con `aria-describedby`. Fuera de
 * un `Field` devuelve las props tal cual. Lo usan todas las primitivas de
 * formulario; úsalo también en controles propios.
 */
export function useFieldControl(props: ControlA11yProps): {
  id: string | undefined;
  required: boolean | undefined;
  'aria-describedby': string | undefined;
  'aria-invalid': ControlA11yProps['aria-invalid'];
} {
  const field = useContext(FieldContext);
  const describedBy =
    [props['aria-describedby'], field?.describedBy].filter(Boolean).join(' ') || undefined;
  return {
    id: props.id ?? field?.controlId,
    required: props.required ?? (field?.required || undefined),
    'aria-describedby': describedBy,
    'aria-invalid': props['aria-invalid'] ?? (field?.invalid || undefined),
  };
}

export interface FieldProps {
  /** Texto de la etiqueta (siempre visible). */
  label: ReactNode;
  /** Ayuda breve bajo el control. */
  hint?: ReactNode;
  /** Mensaje de error: si existe, marca el control como inválido y se anuncia. */
  error?: ReactNode;
  /** Marca el campo como obligatorio (asterisco + `required` en el control). */
  required?: boolean;
  /** Añade «opcional» junto a la etiqueta. */
  optional?: boolean;
  /** Contenido a la derecha de la etiqueta (p. ej. un enlace «Usar todo»). */
  labelAside?: ReactNode;
  /** `id` del control; si se omite se genera uno. */
  htmlFor?: string;
  className?: string;
  /** El control: `Input`, `Select`, `MoneyInput`, `DateInput`, `Textarea`… */
  children: ReactNode;
}

/** Etiqueta + control + ayuda/error, enlazados para lectores de pantalla. */
export function Field({
  label,
  hint,
  error,
  required = false,
  optional = false,
  labelAside,
  htmlFor,
  className,
  children,
}: FieldProps) {
  const autoId = useId();
  const controlId = htmlFor ?? `${autoId}-control`;
  const hintId = `${autoId}-hint`;
  const errorId = `${autoId}-error`;
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const hasHint = hint !== undefined && hint !== null && hint !== false && hint !== '';
  const describedBy = [hasError ? errorId : null, hasHint ? hintId : null].filter(Boolean).join(' ');

  return (
    <FieldContext.Provider
      value={{ controlId, describedBy: describedBy || undefined, invalid: hasError, required }}
    >
      <div className={cx('ui-field', hasError && 'ui-field--invalid', className)}>
        <div className="ui-field__head">
          <label className="ui-field__label" htmlFor={controlId}>
            {label}
            {required && (
              <span className="ui-field__required" aria-hidden="true">
                {' '}
                *
              </span>
            )}
            {optional && <span className="ui-field__optional"> (opcional)</span>}
          </label>
          {labelAside && <span className="ui-field__aside">{labelAside}</span>}
        </div>
        {children}
        {hasHint && (
          <p className="ui-field__hint" id={hintId}>
            {hint}
          </p>
        )}
        {hasError && (
          <p className="ui-field__error" id={errorId} role="alert">
            {error}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}

export interface InputProps extends Omit<ComponentPropsWithRef<'input'>, 'size'> {
  /** Adorno a la izquierda (icono o texto corto, p. ej. un código de moneda). */
  leading?: ReactNode;
  /** Adorno a la derecha. */
  trailing?: ReactNode;
  /** Cifras: fuente monoespaciada tabular y alineación a la derecha. */
  numeric?: boolean;
  /** Clase del contenedor (el `className` normal va al `<input>`). */
  wrapperClassName?: string;
}

/** Campo de texto de una línea. Dentro de `<Field>` se enlaza solo con la etiqueta. */
export function Input({
  leading,
  trailing,
  numeric = false,
  wrapperClassName,
  className,
  type = 'text',
  id,
  required,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...rest
}: InputProps) {
  const a11y = useFieldControl({
    id,
    required,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
  });
  return (
    <div
      className={cx('ui-control', numeric && 'ui-control--numeric', wrapperClassName)}
      data-disabled={rest.disabled || undefined}
    >
      {leading && (
        <span className="ui-control__adornment" aria-hidden="true">
          {leading}
        </span>
      )}
      <input {...rest} {...a11y} type={type} className={cx('ui-control__input', className)} />
      {trailing && <span className="ui-control__adornment">{trailing}</span>}
    </div>
  );
}

export interface TextareaProps extends ComponentPropsWithRef<'textarea'> {
  wrapperClassName?: string;
}

/** Campo de texto de varias líneas (notas). */
export function Textarea({
  wrapperClassName,
  className,
  rows = 3,
  id,
  required,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...rest
}: TextareaProps) {
  const a11y = useFieldControl({
    id,
    required,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
  });
  return (
    <div
      className={cx('ui-control', 'ui-control--textarea', wrapperClassName)}
      data-disabled={rest.disabled || undefined}
    >
      <textarea
        {...rest}
        {...a11y}
        rows={rows}
        className={cx('ui-control__input', 'ui-control__textarea', className)}
      />
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectOptionGroup {
  label: string;
  options: readonly SelectOption[];
}

export interface SelectProps extends Omit<ComponentPropsWithRef<'select'>, 'size' | 'multiple'> {
  /** Opciones o grupos de opciones. Alternativa: pasar `<option>` como hijos. */
  options?: ReadonlyArray<SelectOption | SelectOptionGroup>;
  /** Primera opción vacía (valor `''`), p. ej. «Sin categoría» o «Elige una cuenta». */
  placeholder?: string;
  /** Si es `true`, la opción vacía no se puede volver a elegir. */
  placeholderDisabled?: boolean;
  wrapperClassName?: string;
}

function isGroup(option: SelectOption | SelectOptionGroup): option is SelectOptionGroup {
  return 'options' in option;
}

/** Desplegable nativo (el mejor en móvil y con teclado) con el aspecto del sistema. */
export function Select({
  options,
  placeholder,
  placeholderDisabled = false,
  wrapperClassName,
  className,
  children,
  id,
  required,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...rest
}: SelectProps) {
  const a11y = useFieldControl({
    id,
    required,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
  });
  return (
    <div
      className={cx('ui-control', 'ui-control--select', wrapperClassName)}
      data-disabled={rest.disabled || undefined}
    >
      <select {...rest} {...a11y} className={cx('ui-control__input', 'ui-control__select', className)}>
        {placeholder !== undefined && (
          <option value="" disabled={placeholderDisabled}>
            {placeholder}
          </option>
        )}
        {options?.map((option) =>
          isGroup(option) ? (
            <optgroup key={`group-${option.label}`} label={option.label}>
              {option.options.map((item) => (
                <option key={item.value} value={item.value} disabled={item.disabled}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ) : (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ),
        )}
        {children}
      </select>
      <ChevronDown className="ui-control__chevron" aria-hidden="true" />
    </div>
  );
}
