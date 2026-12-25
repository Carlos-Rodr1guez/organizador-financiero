import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { CurrencyCode, Settings } from '@/domain/types';
import { useMissingRates, useUsedCurrencies } from '@/hooks/queries';
import { formatDate, todayISO } from '@/lib/dates';
import { normalizeRate } from '@/lib/money';
import {
  removeExchangeRate,
  setBaseCurrency,
  setExchangeRate,
  updateSettings,
} from '@/services/settings';
import { Button, ConfirmDialog, Field, Input, LoadingBlock, Select, useToast } from '@/ui';
import { errorMessage } from './shared/format';
import { currencyLabel, currencyName, currencyOptions, localeOptions } from './shared/options';
import { SettingRow, SettingsSection } from './shared/SettingsSection';

interface RateRowProps {
  currency: CurrencyCode;
  baseCurrency: CurrencyCode;
  /** Tipo guardado, o `undefined` si falta. */
  storedRate: string | undefined;
  /** `false` si ninguna cuenta, meta o deuda usa ya esta moneda. */
  inUse: boolean;
}

/** Una moneda con su tipo de cambio manual hacia la base. */
function RateRow({ currency, baseCurrency, storedRate, inUse }: RateRowProps) {
  const toast = useToast();
  const [text, setText] = useState(storedRate ?? '');
  const [seen, setSeen] = useState(storedRate);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  // Si el tipo cambia desde fuera (restaurar una copia, otra pestaña) se muestra el nuevo.
  if (seen !== storedRate) {
    setSeen(storedRate);
    setText(storedRate ?? '');
    setError(null);
  }

  const normalized = normalizeRate(text);
  const dirty = text.trim() !== '' && normalized !== storedRate;
  const name = currencyName(currency);

  const save = async () => {
    if (normalized === null) {
      setError('Escribe un número mayor que cero, con un máximo de 8 decimales.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await setExchangeRate(currency, normalized);
      setText(normalized);
      toast.success(`Tipo de cambio de ${currency} guardado`);
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo guardar el tipo de cambio.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await removeExchangeRate(currency);
      toast.success(`Tipo de cambio de ${currency} quitado`);
    } catch (cause) {
      toast.error(errorMessage(cause, 'No se pudo quitar el tipo de cambio.'));
      setRemoving(false);
    }
  };

  return (
    <li className="ajustes-rate">
      <form
        className="ajustes-rate__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field
          className="ajustes-rate__field"
          label={
            <>
              1 <span className="num">{currency}</span> equivale a
            </>
          }
          hint={
            inUse
              ? (name ?? undefined)
              : `${name ? `${name}. ` : ''}Ya no la usa ninguna cuenta, meta ni deuda.`
          }
          error={error}
        >
          <Input
            numeric
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={text}
            placeholder={storedRate === undefined ? 'Sin definir' : undefined}
            trailing={baseCurrency}
            onChange={(event) => {
              setText(event.currentTarget.value);
              setError(null);
            }}
          />
        </Field>
        <div className="ajustes-rate__actions">
          <Button type="submit" disabled={!dirty} loading={saving}>
            Guardar
          </Button>
          {!inUse && storedRate !== undefined && (
            <Button variant="ghost" onClick={() => void remove()} loading={removing}>
              Quitar
            </Button>
          )}
        </div>
      </form>
    </li>
  );
}

export function CurrencySection({ settings }: { settings: Settings }) {
  const toast = useToast();
  const usedCurrencies = useUsedCurrencies();
  const missingRates = useMissingRates();
  const [pendingBase, setPendingBase] = useState<CurrencyCode | null>(null);

  const { baseCurrency, locale, exchangeRates } = settings;

  const changeLocale = async (next: string) => {
    try {
      await updateSettings({ locale: next });
      toast.success('Formato regional actualizado');
    } catch (cause) {
      toast.error(errorMessage(cause, 'No se pudo cambiar el formato regional.'));
    }
  };

  const foreignInUse = (usedCurrencies ?? []).filter((currency) => currency !== baseCurrency);
  const storedNotInUse = Object.keys(exchangeRates)
    .filter((currency) => currency !== baseCurrency && !foreignInUse.includes(currency))
    .sort();
  const pendingHasRate = pendingBase !== null && exchangeRates[pendingBase] !== undefined;

  return (
    <SettingsSection
      title="Moneda"
      description="Los totales consolidados se muestran en la moneda base. Los tipos de cambio son manuales: la aplicación nunca consulta internet."
    >
      <SettingRow
        label="Moneda base"
        description="En ella se expresan el patrimonio, los presupuestos y los reportes."
      >
        <Select
          aria-label="Moneda base"
          options={currencyOptions([baseCurrency])}
          value={baseCurrency}
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (next !== baseCurrency) setPendingBase(next);
          }}
        />
      </SettingRow>

      <SettingRow
        label="Formato regional"
        description={`Cómo se escriben cifras y fechas. Hoy: ${formatDate(todayISO(), locale, 'long')}.`}
      >
        <Select
          aria-label="Formato regional"
          options={localeOptions(locale)}
          value={locale}
          onChange={(event) => void changeLocale(event.currentTarget.value)}
        />
      </SettingRow>

      <div className="ajustes-block">
        <h3 className="ajustes-block__title">Tipos de cambio</h3>
        {usedCurrencies === undefined || missingRates === undefined ? (
          <LoadingBlock shape="text" rows={2} label="Cargando los tipos de cambio…" />
        ) : (
          <>
            {missingRates.length > 0 && (
              <div className="notice" role="status">
                <TriangleAlert aria-hidden="true" />
                <p>
                  {missingRates.length === 1
                    ? `Falta el tipo de cambio de ${missingRates[0]}.`
                    : `Faltan los tipos de cambio de ${missingRates.join(', ')}.`}{' '}
                  Hasta que lo indiques, los importes en{' '}
                  {missingRates.length === 1 ? 'esa moneda' : 'esas monedas'} quedan fuera de los totales
                  en {baseCurrency}.
                </p>
              </div>
            )}
            {foreignInUse.length === 0 && storedNotInUse.length === 0 ? (
              <p className="muted">
                Todas tus cuentas, metas y deudas están en {baseCurrency}: no hace falta ningún tipo de
                cambio. Cuando crees una cuenta en otra moneda, aparecerá aquí.
              </p>
            ) : (
              <ul className="ajustes-rates" aria-label="Tipos de cambio">
                {foreignInUse.map((currency) => (
                  <RateRow
                    key={currency}
                    currency={currency}
                    baseCurrency={baseCurrency}
                    storedRate={exchangeRates[currency]}
                    inUse
                  />
                ))}
                {storedNotInUse.map((currency) => (
                  <RateRow
                    key={currency}
                    currency={currency}
                    baseCurrency={baseCurrency}
                    storedRate={exchangeRates[currency]}
                    inUse={false}
                  />
                ))}
              </ul>
            )}
            <p className="muted text-sm">
              El tipo vigente se aplica a todo el historial; no se guardan tipos de cambio por fecha.
            </p>
          </>
        )}
      </div>

      <ConfirmDialog
        open={pendingBase !== null}
        onClose={() => setPendingBase(null)}
        onConfirm={async () => {
          if (pendingBase === null) return;
          await setBaseCurrency(pendingBase);
          toast.success(`Moneda base: ${pendingBase}`);
        }}
        title={pendingBase ? `¿Cambiar la moneda base a ${currencyLabel(pendingBase)}?` : ''}
        description={
          pendingHasRate
            ? `Los tipos de cambio se recalcularán hacia ${pendingBase ?? ''} a partir de los actuales; conviene revisarlos después.`
            : `No tienes tipo de cambio para ${pendingBase ?? ''}, así que los tipos actuales se borrarán y tendrás que escribirlos de nuevo.`
        }
        confirmLabel="Cambiar moneda base"
        tone="default"
      >
        <p>
          Los importes de los presupuestos no se convierten: conservan la misma cifra, ahora en{' '}
          {pendingBase}. Las cuentas y sus movimientos no cambian.
        </p>
      </ConfirmDialog>
    </SettingsSection>
  );
}
