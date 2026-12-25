import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, HardDrive, Upload } from 'lucide-react';
import { useApplyTheme } from '@/app/useApplyTheme';
import { ACCOUNT_TYPE_LABELS, PALETTE } from '@/domain/constants';
import { isDomainError } from '@/domain/errors';
import { ACCOUNT_TYPES, type AccountType, type CurrencyCode, type Minor, type Settings } from '@/domain/types';
import { useAccountBalances, useSettings } from '@/hooks/queries';
import { ROUTES } from '@/routes';
import { createAccount } from '@/services/accounts';
import { completeOnboarding, setBaseCurrency, updateSettings } from '@/services/settings';
import {
  Button,
  cx,
  Field,
  FormatProvider,
  Input,
  Ledger,
  LedgerRow,
  LoadingBlock,
  Money,
  MoneyInput,
  Select,
  ToastProvider,
  useToast,
} from '@/ui';
import { RestoreBackupDialog } from '../ajustes/shared/RestoreBackupDialog';
import { errorMessage } from '../ajustes/shared/format';
import { currencyOptions, localeOptions } from '../ajustes/shared/options';
import './bienvenida.css';

const STEPS = [
  { title: 'Moneda y formato', short: 'Moneda' },
  { title: 'Tu primera cuenta', short: 'Cuenta' },
  { title: 'Tus datos, en este dispositivo', short: 'Tus datos' },
] as const;

type StepIndex = 0 | 1 | 2;

const ACCOUNT_TYPE_OPTIONS = ACCOUNT_TYPES.map((type) => ({
  value: type,
  label: ACCOUNT_TYPE_LABELS[type],
}));

const MAX_ACCOUNT_NAME_LENGTH = 60;

function isAccountType(value: string): value is AccountType {
  return ACCOUNT_TYPES.some((type) => type === value);
}

interface StepProps {
  settings: Settings;
  onNext: () => void;
  onBack: () => void;
}

/** Paso 1: moneda base y formato regional. */
function CurrencyStep({ settings, onNext, onRestore }: Pick<StepProps, 'settings' | 'onNext'> & { onRestore: () => void }) {
  const [currency, setCurrency] = useState<CurrencyCode>(settings.baseCurrency);
  const [locale, setLocale] = useState(settings.locale);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (currency !== settings.baseCurrency) await setBaseCurrency(currency);
      if (locale !== settings.locale) await updateSettings({ locale });
      onNext();
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudieron guardar la moneda y el formato.'));
      setSaving(false);
    }
  };

  return (
    <form
      className="bienvenida-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="bienvenida-lead">
        Elige la moneda en la que quieres ver tus totales. Podrás tener cuentas en otras monedas y
        cambiar esto más adelante en Ajustes.
      </p>
      <Field label="Moneda base" required>
        <Select
          options={currencyOptions([settings.baseCurrency])}
          value={currency}
          onChange={(event) => setCurrency(event.currentTarget.value)}
          disabled={saving}
        />
      </Field>
      <Field label="Formato regional" required hint="Cómo se escriben las cifras y las fechas.">
        <Select
          options={localeOptions(settings.locale)}
          value={locale}
          onChange={(event) => setLocale(event.currentTarget.value)}
          disabled={saving}
        />
      </Field>
      {error && (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
      <div className="bienvenida-actions">
        <Button type="submit" variant="primary" iconRight={<ArrowRight aria-hidden="true" />} loading={saving}>
          Continuar
        </Button>
      </div>
      <div className="bienvenida-alt">
        <p>¿Ya usabas la aplicación en otro dispositivo o navegador?</p>
        <Button variant="ghost" iconLeft={<Upload aria-hidden="true" />} onClick={onRestore} disabled={saving}>
          Restaurar una copia de seguridad
        </Button>
      </div>
    </form>
  );
}

/** Paso 2: crear la primera cuenta con su saldo inicial. */
function AccountStep({ settings, onNext, onBack }: StepProps) {
  const toast = useToast();
  const balances = useAccountBalances({ includeArchived: true });
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [currency, setCurrency] = useState<CurrencyCode>(settings.baseCurrency);
  const [openingBalance, setOpeningBalance] = useState<Minor | null>(null);
  const [balanceInvalid, setBalanceInvalid] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const backButton = (
    <Button iconLeft={<ArrowLeft aria-hidden="true" />} onClick={onBack} disabled={saving}>
      Atrás
    </Button>
  );

  if (balances === undefined) {
    return <LoadingBlock shape="ledger" rows={2} label="Cargando las cuentas…" />;
  }

  // Si ya hay cuentas (paso repetido o página recargada) no se pide otra.
  if (balances.length > 0) {
    return (
      <div className="bienvenida-form">
        <p className="bienvenida-lead">
          {balances.length === 1 ? 'Ya tienes tu primera cuenta.' : 'Ya tienes estas cuentas.'} Podrás
          añadir más, editarlas o registrar tarjetas desde Cuentas.
        </p>
        <Ledger label="Cuentas creadas">
          {balances.map(({ account, balance }) => (
            <LedgerRow
              key={account.id}
              title={account.name}
              meta={ACCOUNT_TYPE_LABELS[account.type]}
              amount={<Money amount={balance} currency={account.currency} tone="auto" />}
              amountMeta="Saldo"
            />
          ))}
        </Ledger>
        <div className="bienvenida-actions">
          {backButton}
          <Button variant="primary" iconRight={<ArrowRight aria-hidden="true" />} onClick={onNext}>
            Continuar
          </Button>
        </div>
      </div>
    );
  }

  const save = async () => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setNameError('Ponle un nombre a la cuenta.');
      return;
    }
    if (trimmed.length > MAX_ACCOUNT_NAME_LENGTH) {
      setNameError(`El nombre no puede pasar de ${MAX_ACCOUNT_NAME_LENGTH} caracteres.`);
      return;
    }
    if (balanceInvalid) return;
    setSaving(true);
    setError(null);
    try {
      const account = await createAccount({
        name: trimmed,
        type,
        currency,
        openingBalance: openingBalance ?? 0,
        color: PALETTE[0] ?? '#2f6f4f',
      });
      toast.success(`Cuenta «${account.name}» creada`);
      onNext();
    } catch (cause) {
      const message = errorMessage(cause, 'No se pudo crear la cuenta.');
      if (isDomainError(cause) && cause.details.field === 'name') setNameError(message);
      else setError(message);
      setSaving(false);
    }
  };

  return (
    <form
      className="bienvenida-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="bienvenida-lead">
        Una cuenta es cualquier lugar donde tienes dinero: el efectivo, una cuenta bancaria, una
        tarjeta. Empieza por la que más uses.
      </p>
      <Field label="Nombre" required error={nameError}>
        <Input
          value={name}
          maxLength={MAX_ACCOUNT_NAME_LENGTH}
          autoComplete="off"
          disabled={saving}
          onChange={(event) => {
            setName(event.currentTarget.value);
            setNameError(null);
          }}
        />
      </Field>
      <div className="form-grid">
        <Field label="Tipo" required>
          <Select
            options={ACCOUNT_TYPE_OPTIONS}
            value={type}
            disabled={saving}
            onChange={(event) => {
              const next = event.currentTarget.value;
              if (isAccountType(next)) setType(next);
            }}
          />
        </Field>
        <Field label="Moneda" required>
          <Select
            options={currencyOptions([settings.baseCurrency, currency])}
            value={currency}
            disabled={saving}
            onChange={(event) => setCurrency(event.currentTarget.value)}
          />
        </Field>
      </div>
      <Field
        label="Saldo inicial"
        optional
        hint={
          type === 'credit_card'
            ? 'Lo que debes hoy en la tarjeta, en negativo. Si no debes nada, déjalo vacío.'
            : 'Lo que hay hoy en la cuenta. Si lo dejas vacío empieza en cero.'
        }
        error={balanceInvalid ? 'Ese importe no se entiende. Usa solo cifras, con coma o punto para los decimales.' : undefined}
      >
        <MoneyInput
          value={openingBalance}
          onChange={setOpeningBalance}
          onInvalidChange={setBalanceInvalid}
          currency={currency}
          allowNegative
          disabled={saving}
        />
      </Field>
      {error && (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
      <div className="bienvenida-actions">
        {backButton}
        <Button type="submit" variant="primary" iconRight={<ArrowRight aria-hidden="true" />} loading={saving}>
          Crear cuenta y continuar
        </Button>
      </div>
    </form>
  );
}

/** Paso 3: dónde viven los datos y por qué conviene hacer copias. */
function DataStep({ onBack, onFinish }: { onBack: () => void; onFinish: () => Promise<void> }) {
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    setFinishing(true);
    setError(null);
    try {
      await onFinish();
    } catch (cause) {
      setError(errorMessage(cause, 'No se pudo terminar la configuración.'));
      setFinishing(false);
    }
  };

  return (
    <div className="bienvenida-form">
      <div className="bienvenida-note">
        <HardDrive aria-hidden="true" />
        <div className="stack stack--tight">
          <p>
            Todo lo que registres se guarda solo en este dispositivo: no hay cuenta, ni servidor, ni
            conexión a internet de por medio.
          </p>
          <p>
            Por eso conviene exportar una copia de seguridad de vez en cuando desde Ajustes: es la única
            forma de recuperar tus datos si cambias de dispositivo o se borran los del navegador.
          </p>
        </div>
      </div>
      {error && (
        <p className="ui-field__error" role="alert">
          {error}
        </p>
      )}
      <div className="bienvenida-actions">
        <Button iconLeft={<ArrowLeft aria-hidden="true" />} onClick={onBack} disabled={finishing}>
          Atrás
        </Button>
        <Button variant="primary" onClick={() => void finish()} loading={finishing}>
          Empezar
        </Button>
      </div>
    </div>
  );
}

function Welcome() {
  const settings = useSettings();
  const navigate = useNavigate();
  const [step, setStep] = useState<StepIndex>(0);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const firstRender = useRef(true);

  useApplyTheme(settings?.theme);

  useEffect(() => {
    document.title = 'Te damos la bienvenida · Organizador financiero';
  }, []);

  // Al cambiar de paso el foco va a su título, para lectores de pantalla y teclado.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    stepHeadingRef.current?.focus();
    document.documentElement.scrollTop = 0;
  }, [step]);

  if (settings?.onboardingDone) {
    return <Navigate to={ROUTES.inicio} replace />;
  }

  const current = STEPS[step];

  return (
    <FormatProvider locale={settings?.locale ?? 'es-PE'} baseCurrency={settings?.baseCurrency ?? 'PEN'}>
      <main className="bienvenida">
        <div className="bienvenida__frame">
          <header className="bienvenida__masthead">
            <p className="bienvenida__brand">
              <span className="bienvenida__brand-name">Organizador</span>
              <span className="bienvenida__brand-sub">financiero</span>
            </p>
            <h1 className="bienvenida__title">Te damos la bienvenida</h1>
            <p className="bienvenida__subtitle">
              Tres pasos breves y empiezas a llevar tus cuentas. Sin registro y sin conexión.
            </p>
            <ol className="bienvenida-steps" aria-label="Pasos">
              {STEPS.map((item, index) => (
                <li
                  key={item.title}
                  className={cx(
                    'bienvenida-steps__item',
                    index === step && 'bienvenida-steps__item--current',
                    index < step && 'bienvenida-steps__item--done',
                  )}
                  aria-current={index === step ? 'step' : undefined}
                >
                  <span className="bienvenida-steps__number" aria-hidden="true">
                    {index < step ? <Check /> : `0${index + 1}`}
                  </span>
                  <span className="bienvenida-steps__label">
                    <span className="sr-only">
                      Paso {index + 1}
                      {index < step ? ' (completado)' : ''}:{' '}
                    </span>
                    {item.short}
                  </span>
                </li>
              ))}
            </ol>
          </header>

          <section className="panel bienvenida__step" aria-labelledby="bienvenida-paso">
            <p className="eyebrow">
              Paso {step + 1} de {STEPS.length}
            </p>
            <h2 id="bienvenida-paso" className="bienvenida__step-title" tabIndex={-1} ref={stepHeadingRef}>
              {current.title}
            </h2>
            {settings === undefined ? (
              <LoadingBlock shape="text" rows={4} label="Preparando la aplicación…" />
            ) : step === 0 ? (
              <CurrencyStep
                settings={settings}
                onNext={() => setStep(1)}
                onRestore={() => setRestoreOpen(true)}
              />
            ) : step === 1 ? (
              <AccountStep settings={settings} onNext={() => setStep(2)} onBack={() => setStep(0)} />
            ) : (
              <DataStep
                onBack={() => setStep(1)}
                onFinish={async () => {
                  await completeOnboarding();
                  navigate(ROUTES.inicio, { replace: true });
                }}
              />
            )}
          </section>
        </div>
      </main>

      <RestoreBackupDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        onRestored={() => navigate(ROUTES.inicio, { replace: true })}
        context="onboarding"
      />
    </FormatProvider>
  );
}

/** Primer uso: moneda, primera cuenta y aviso sobre los datos locales. Se muestra fuera del armazón. */
export default function BienvenidaPage() {
  return (
    <ToastProvider>
      <Welcome />
    </ToastProvider>
  );
}
