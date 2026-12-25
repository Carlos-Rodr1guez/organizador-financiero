# Contrato del proyecto — Organizador financiero

PWA personal, 100 % local y sin red. Este documento resume lo que TODOS los agentes deben respetar. La fuente de verdad son los archivos citados: si este resumen y el código difieren, manda el código (y avisa).

## 1. Stack y comandos

Vite 8 · React 19 · TypeScript 6 (strict + `noUncheckedIndexedAccess`) · react-router-dom 7 (HashRouter) · Dexie 4 + dexie-react-hooks · Recharts 3 · zod 4 · date-fns 4 · lucide-react · vite-plugin-pwa 2 (Workbox) · Vitest 5 + fake-indexeddb + Testing Library.

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor en `http://localhost:5173` (strictPort) |
| `npm run build` | `tsc -b && vite build` (genera `dist/` + service worker) |
| `npm run preview` | Sirve `dist/` en `http://localhost:4173` (strictPort) |
| `npm test` | `vitest run` (jsdom; `src/test/setup.ts` carga `fake-indexeddb/auto` y jest-dom) |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | ESLint (prohíbe `any`, `@ts-ignore` y `console.*`) |
| `npm run icons` | Regenera los PNG/SVG de `public/` (sin dependencias) |

- Alias `@` → `src`. Tests junto al código: `*.test.ts(x)`; `globals: true` (no hace falta importar `describe/it/expect`).
- En tests con base de datos: `beforeEach(() => resetDatabase())` de `@/db/db`.
- `base: './'`: la app funciona desde cualquier ruta. Nada de URLs absolutas ni CDNs.
- No se añaden dependencias sin pedirlo al orquestador.

## 2. Reglas de dominio

1. **Dinero en enteros** de unidad mínima (`Minor`, céntimos). Nunca floats. Parseo y formato SOLO con `src/lib/money.ts` (`parseMoney`, `formatMoney`, `minorToDecimalString`, `sumMoney`, `convert`…).
2. **Los saldos no se guardan**, se derivan: saldo inicial + ingresos − gastos − transferencias salientes + transferencias entrantes. Tarjeta de crédito: saldo negativo = deuda; pagarla es una transferencia hacia ella (`payCreditCard`).
3. **Fechas** `YYYY-MM-DD` (día local) y meses `YYYY-MM`, como strings. Se comparan con `<`/`>`. Aritmética SOLO con `src/lib/dates.ts`. Prohibido `new Date('YYYY-MM-DD')` (lo interpreta como UTC) y `toISOString().slice(0, 10)`.
4. **Multi-moneda**: cada cuenta, meta y deuda tiene moneda. Los totales consolidados van en moneda base (por defecto `PEN`, locale `es-PE`) usando tipos de cambio manuales. Si falta un tipo de cambio, esos importes se EXCLUYEN y la moneda aparece en `missingRates`: la interfaz debe avisarlo, nunca inventar un valor.
5. **Atomicidad**: toda operación que toca varias tablas va en `db.transaction('rw', …)`.
6. **Sin huérfanos**: borrar cuenta/categoría/meta/deuda/regla con datos asociados se trata explícitamente (ver §5).
7. **Prohibido**: datos de demostración, números inventados, botones sin función, «próximamente», TODOs visibles. Sin datos → estado vacío con la acción para crear. Las categorías por defecto sí se siembran (son configuración editable).
8. **Idioma**: interfaz en español neutro con tuteo; código e identificadores en inglés; rutas en español.
9. **Sin red**: ninguna petición externa. Fuentes autoalojadas con @fontsource.

### Tipos de cambio (decisión)

`Settings.exchangeRates: Record<moneda, string>` — **string decimal**, p. ej. `{ "USD": "3.75" }`.

- Significado: «1 unidad mayor de la moneda = N unidades mayores de la moneda base». La base no necesita entrada (vale 1; si existe se ignora).
- Formato: positivo, máximo 8 decimales; forma canónica con `normalizeRate` (`"3,750"` → `"3.75"`).
- Por qué string y no entero escalado: es exactamente lo que el usuario escribe, se lee bien en el JSON de la copia y no obliga a fijar una escala en el formato de archivo. Internamente `parseRate` lo pasa a BigInt ×10⁸.
- Conversión (`convert`): `amount × tasa(origen) × 10^dec(destino) ÷ (tasa(destino) × 10^dec(origen))`, todo en BigInt, con **un único redondeo bancario (half-even)** al final. Devuelve `null` si falta un tipo.
- Decimales por moneda vía `Intl` (`currencyDecimals`: PEN 2, JPY 0, KWD 3).
- No hay tipos de cambio históricos: el tipo vigente se aplica a todo el historial. Las transferencias entre monedas guardan su contravalor real en `toAmount`.
- Los informes convierten movimiento a movimiento y luego suman.

## 3. Modelo (`src/domain/types.ts`)

IDs: `newId()` (= `crypto.randomUUID()`). Excepción: las categorías por defecto tienen IDs estables `default-…` para que fusionar copias no las duplique. Marcas de tiempo: `nowIso()`.

| Entidad | Campos |
| --- | --- |
| `Settings` (fila única, id `'app'`) | `baseCurrency`, `locale`, `theme: 'system'\|'light'\|'dark'`, `exchangeRates`, `onboardingDone`, `lastBackupAt: string\|null`, `updatedAt` |
| `Account` | `id`, `name`, `type: 'cash'\|'bank'\|'savings'\|'credit_card'\|'investment'\|'other'`, `currency`, `openingBalance` (con signo), `creditLimit?`, `closingDay?`, `dueDay?` (1–31, solo tarjeta), `color`, `archived`, `createdAt`, `updatedAt` |
| `Category` | `id`, `name`, `kind: 'income'\|'expense'`, `color`, `icon` (nombre lucide kebab-case), `archived` |
| `Transaction` | `id`, `date`, `type: 'income'\|'expense'\|'transfer'`, `amount` (> 0), `accountId`, `toAccountId?`, `toAmount?`, `categoryId?`, `note`, `tags[]`, `debtId?`, `goalId?`, `recurringId?`, `createdAt`, `updatedAt` |
| `Budget` | `id`, `categoryId`, `month`, `amount` (> 0, en moneda base) — único por `categoryId+month` |
| `Goal` | `id`, `name`, `targetAmount`, `currency`, `targetDate?`, `accountId?` (misma moneda), `color`, `archived`, `createdAt` |
| `GoalContribution` | `id`, `goalId`, `date`, `amount` (≠ 0; negativo = retiro), `note`, `transactionId?` |
| `Debt` | `id`, `name`, `direction: 'i_owe'\|'owed_to_me'`, `counterparty`, `principal`, `currency`, `annualRatePct?`, `startDate`, `dueDate?`, `note`, `closed`, `createdAt` |
| `RecurringRule` | `id`, `template` (`RecurringTemplate`: movimiento sin id ni fecha), `frequency: 'weekly'\|'biweekly'\|'monthly'\|'yearly'`, `interval`, `startDate` (ancla), `nextDate`, `endDate?`, `active`, `createdAt` |

Semántica clave:

- **Transferencia** = UN registro: sale de `accountId`, entra en `toAccountId`. `amount` en moneda de origen. `toAmount` solo existe si las monedas difieren (importe que entra, en moneda de destino). Sin categoría.
- **Pago de deuda** = movimiento con `debtId`: `expense` si `i_owe`, `income` si `owed_to_me`, en una cuenta de la moneda de la deuda. Pendiente = `principal − Σ pagos`.
- **Meta**: ahorrado = Σ aportes. Un aporte puede crear además la transferencia real a la cuenta vinculada (`transactionId`).
- **Recurrentes**: ocurrencia k = `startDate + k × interval` (`recurrenceDate`), así un día 31 no se desplaza. `biweekly` = cada 14 días. Nada se materializa solo.
- **Extras respecto al encargo** (añadidos y documentados): `Settings.id/updatedAt`, `RecurringRule.startDate/createdAt`.

Otros archivos de dominio:

- `src/domain/errors.ts` — `DomainError` (`code`, `message` en español, `details`) e `isDomainError`. Códigos: `NOT_FOUND`, `VALIDATION`, `DUPLICATE`, `IN_USE`, `CURRENCY_MISMATCH`, `MISSING_RATE`, `ARCHIVED`, `INVALID_BACKUP`, `UNSUPPORTED_VERSION`, `PASSWORD_REQUIRED`, `WRONG_PASSWORD`, `CSV_PARSE`, `NOT_SUPPORTED`.
- `src/domain/constants.ts` — `DEFAULT_SETTINGS`, `DEFAULT_CATEGORIES`, `COMMON_CURRENCIES`, `COMMON_LOCALES`, `PALETTE`, `CATEGORY_ICONS` (+ `FALLBACK_CATEGORY_ICON`), etiquetas en español (`ACCOUNT_TYPE_LABELS`, `DEBT_DIRECTION_LABELS`, `FREQUENCY_LABELS`).
- `src/domain/schemas.ts` — esquemas zod de cada entidad persistida (los usa la copia de seguridad).

## 4. Base de datos (`src/db/db.ts`)

`db` (clase `FinanceDB`, nombre `organizador-financiero`, versión 1), `resetDatabase()`, `allTables()`, `buildDefaultSettings()`.

| Tabla | Índices |
| --- | --- |
| `settings` | `id` |
| `accounts` | `id, type, currency, name` |
| `categories` | `id, kind, name` |
| `transactions` | `id, date, type, accountId, toAccountId, categoryId, debtId, goalId, recurringId, *tags, [accountId+date], [toAccountId+date], [categoryId+date]` |
| `budgets` | `id, &[categoryId+month], month, categoryId` |
| `goals` | `id, accountId` |
| `goalContributions` | `id, goalId, date, transactionId` |
| `debts` | `id, direction` |
| `recurringRules` | `id, nextDate` |

- IndexedDB no indexa booleanos: `archived`, `closed`, `active` se filtran en memoria.
- `on('populate')` siembra ajustes y categorías por defecto la primera vez.
- Cambiar el esquema = nueva `version(n)` con `upgrade`; nunca se edita una versión publicada.

## 5. Servicios (`src/services/*.ts`)

Capa de datos. **Las firmas son el contrato**: el agente de servicios rellena los cuerpos (hoy `throw new Error('not implemented')`) sin cambiarlas. El JSDoc de cada función fija validaciones, errores y atomicidad. La interfaz NUNCA usa `db` directamente (salvo `OnboardingGate`): lecturas por hooks, escrituras llamando al servicio.

| Archivo | Exporta |
| --- | --- |
| `accounts.ts` | `listAccounts`, `getAccount`, `createAccount`, `updateAccount`, `archiveAccount`, `unarchiveAccount`, `getAccountUsage`, `deleteAccount`, `getAccountBalance`, `getAccountBalances`, `getNetWorth`, `getCreditCardSummary`, `payCreditCard` |
| `categories.ts` | `listCategories`, `getCategory`, `createCategory`, `updateCategory`, `archiveCategory`, `unarchiveCategory`, `getCategoryUsage`, `deleteCategory`, `restoreDefaultCategories` |
| `transactions.ts` | `listTransactions`, `countTransactions`, `getTransaction`, `getTransactionTotals`, `createTransaction`, `updateTransaction`, `createTransfer`, `updateTransfer`, `deleteTransaction`, `deleteTransactions`, `duplicateTransaction`, `listTags` |
| `budgets.ts` | `listBudgetsForMonth`, `getBudgetMonthSummary`, `setBudget` (upsert), `deleteBudget`, `copyBudgets`, `copyBudgetsFromPreviousMonth` |
| `goals.ts` | `listGoals`, `getGoal`, `createGoal`, `updateGoal`, `archiveGoal`, `unarchiveGoal`, `deleteGoal`, `listContributions`, `addContribution`, `updateContribution`, `deleteContribution`, `getGoalProgress`, `listGoalProgress` |
| `debts.ts` | `listDebts`, `getDebt`, `createDebt`, `updateDebt`, `closeDebt`, `reopenDebt`, `deleteDebt`, `listDebtPayments`, `registerDebtPayment`, `getDebtStatus`, `listDebtStatuses`, `getDebtTotals`, `buildAmortizationSchedule` (pura), `getDebtAmortization` |
| `recurring.ts` | `listRecurringRules`, `getRecurringRule`, `createRecurringRule`, `updateRecurringRule`, `setRecurringActive`, `deleteRecurringRule`, `listDueRecurring`, `materializeRecurring`, `materializeNextOccurrence`, `skipNextOccurrence`, `materializeAllDue` |
| `settings.ts` | `getSettings`, `updateSettings`, `setExchangeRate`, `removeExchangeRate`, `setBaseCurrency`, `listUsedCurrencies`, `listMissingRates`, `completeOnboarding`, `wipeAllData`, `requestPersistentStorage`, `getStorageStatus` |
| `reports.ts` | `getPeriodSummary`, `getMonthlySeries`, `getCategoryBreakdown`, `getNetWorthSeries`, `getCashFlow`, `comparePeriods` |
| `backup.ts` | `exportBackup`, `serializeBackup`, `createBackupFile`, `isEncryptedBackup`, `parseBackup`, `countBackupRows`, `importBackup`, `encryptText`, `decryptText` + esquemas `backupFileSchema`, `encryptedBackupSchema` y constantes |
| `csv.ts` | `escapeCsvCell`, `exportTransactionsCsv`, `parseCsv`, `suggestCsvMapping`, `previewCsvImport`, `importCsv` |
| `index.ts` | Reexporta cada módulo como espacio de nombres (`accounts.createAccount`…) y `DomainError` |

### Reglas de borrado

| Entidad | Sin datos asociados | Con datos asociados |
| --- | --- | --- |
| Cuenta | se borra | `IN_USE` → archivar, o `deleteAccount(id, { strategy: 'cascade' })` (borra sus movimientos y reglas; desvincula metas) |
| Categoría | se borra | `IN_USE` → archivar, o `deleteCategory(id, { reassignTo })` (otra categoría del mismo tipo, o `null` = sin categoría) |
| Meta | se borra | se borran sus aportes; los movimientos ligados se conservan sin `goalId` |
| Deuda | se borra | `IN_USE` → cerrar, o `deleteDebt(id, { unlinkPayments: true })` (los pagos quedan como movimientos normales) |
| Regla recurrente | se borra | los movimientos generados se conservan sin `recurringId` |
| Movimiento | se borra | si tenía un aporte de meta ligado, el aporte se borra con él |

### Requisito para servicios de LECTURA

Los hooks los ejecutan dentro de `useLiveQuery`. Dentro de una lectura solo se pueden esperar operaciones de Dexie (nada de `setTimeout`, `fetch`, WebCrypto…), y no se escribe. `getSettings` devuelve los valores por defecto si la fila no existe, sin escribirla.

## 6. Hooks (`src/hooks/queries.ts`)

Implementados con `useLiveQuery`. Devuelven `undefined` mientras cargan; los de una entidad por id devuelven `null` si no existe. Los filtros/opciones se comparan por contenido (no hace falta `useMemo`). Un error del servicio distinto de `NOT_FOUND` se relanza en el render (lo captura `ErrorBoundary`).

- Ajustes: `useSettings`, `useUsedCurrencies`, `useMissingRates`
- Cuentas: `useAccounts`, `useAccount`, `useAccountBalances`, `useAccountBalance`, `useAccountUsage`, `useNetWorth`, `useCreditCardSummary`
- Categorías: `useCategories`, `useCategory`, `useCategoryUsage`
- Movimientos: `useTransactions(filters, options)`, `useTransactionCount`, `useTransaction`, `useTransactionTotals`, `useTags`
- Presupuestos: `useBudgetsForMonth(month)` (resumen con gastado/restante), `useBudgetRows(month)`
- Metas: `useGoals`, `useGoal`, `useGoalsProgress`, `useGoalProgress`, `useGoalContributions`
- Deudas: `useDebts`, `useDebt`, `useDebtStatuses`, `useDebtStatus`, `useDebtPayments`, `useDebtTotals`
- Recurrentes: `useRecurringRules`, `useDueRecurring`
- Informes: `useReportSummary`, `useReportMonthlySeries`, `useReportCategoryBreakdown`, `useReportNetWorthSeries`, `useReportCashFlow`, `useReportComparison`

Mientras los servicios no estén implementados, cualquier hook lanza `not implemented`: las páginas provisionales no los usan.

## 7. Librerías (`src/lib`)

- `money.ts` — `currencyDecimals`, `isValidCurrencyCode`, `parseMoney` (texto → `Minor \| null`, nunca redondea), `minorToDecimalString`, `formatMoney(amount, currency, locale, { signDisplay, compact, withSymbol })`, `sumMoney`/`addMoney`/`subtractMoney` (lanzan `RangeError` ante no enteros o desbordamiento), `divRoundHalfEven`, `mulDiv`, `percentOf`, `ratioPct`, `parseRate`/`normalizeRate`/`isValidRate`, `hasRate`, `convert`, `convertToBase`, `impliedRate`.
- `dates.ts` — `todayISO`, `toISODate`, `parseISODate`, `isValidISODate`, `isValidYearMonth`, `addDays`, `addMonths`, `addYears`, `diffInDays`, `diffInMonths`, `monthOf`, `currentMonth`, `daysInMonth`, `addMonthsToMonth`, `previousMonth`, `nextMonth`, `monthRange`, `yearRange`, `weekRange` (lunes–domingo), `dateInMonth`, `nextDayOfMonth`, `previousDayOfMonth`, `assertRange`, `isWithinRange`, `rangeLengthInDays`, `isFullMonthsRange`, `monthsInRange`, `daysInRange`, `bucketStart`, `splitRange`, `PERIOD_PRESETS` + `PERIOD_PRESET_LABELS` + `periodRange`, `previousPeriod`, `samePeriodLastYear`, `recurrenceDate`, `nextRecurrenceAfter`, `formatDate`, `formatMonth`.

Ambas con tests unitarios (`*.test.ts`).

## 8. Rutas y armazón

`src/main.tsx` → `src/App.tsx` (`ErrorBoundary` + `HashRouter`) → `src/routes.tsx` (`AppRoutes`, `ROUTES`, `NAV_ITEMS`, `accountPath(id)`), con carga perezosa por página.

| Ruta | Archivo |
| --- | --- |
| `/` | `src/pages/inicio/index.tsx` |
| `/movimientos` | `src/pages/movimientos/index.tsx` |
| `/cuentas` | `src/pages/cuentas/index.tsx` |
| `/cuentas/:id` | `src/pages/cuentas/detalle.tsx` |
| `/presupuestos` | `src/pages/presupuestos/index.tsx` |
| `/metas` | `src/pages/metas/index.tsx` |
| `/deudas` | `src/pages/deudas/index.tsx` |
| `/categorias` | `src/pages/categorias/index.tsx` |
| `/reportes` | `src/pages/reportes/index.tsx` |
| `/ajustes` | `src/pages/ajustes/index.tsx` |
| `/bienvenida` | `src/pages/bienvenida/index.tsx` |
| cualquier otra | `src/pages/NoEncontrada.tsx` |

- Cada página es un **`export default`** de un componente sin props. Los componentes propios de una página viven en su carpeta.
- `src/app/AppShell.tsx` — export nombrado `AppShell({ children? })`; se usa como ruta de diseño (renderiza `children ?? <Outlet />`).
- `src/app/OnboardingGate.tsx` — mientras `settings.onboardingDone` sea falso, toda ruta redirige a `/bienvenida`. La bienvenida se renderiza FUERA del armazón y debe terminar llamando a `completeOnboarding()` y navegando a `/`.
- **PWA**: `registerType: 'prompt'` e `injectRegister: false`. El service worker NO se registra solo: el armazón debe usar `useRegisterSW` de `virtual:pwa-register/react` (tipos ya referenciados) y mostrar el aviso «Hay una versión nueva» con el botón de actualizar, y «Lista para usar sin conexión».
- **Estilos**: `main.tsx` solo importa `src/styles/index.css`; todo el CSS global (tokens, fuentes @fontsource) cuelga de ahí. CSS propio con custom properties; sin Tailwind ni librerías de componentes.
- **Enlaces a `/movimientos` con filtros**: se construyen SIEMPRE con `ledgerPath()` de `src/pages/movimientos/filters.ts` (parámetros `periodo`, `desde`, `hasta`, `cuentas`, `categorias` —con el valor `sin-categoria`—, `tipos`, `q`, `etiquetas`, `vista`; además `?nuevo=1` y `?pendientes=1`).
- **CSP**: `vite.config.ts` inserta la `Content-Security-Policy` en `index.html` solo al compilar. No se admiten scripts en línea (el tema inicial lo aplica `public/theme-init.js`) ni `eval` (`zod` va en modo `jitless`).
- Tema: `Settings.theme` (`system`/`light`/`dark`); `index.html` declara `color-scheme: light dark`.

## 9. Mapa de propiedad

| Ruta | Dueño |
| --- | --- |
| `package.json`, `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `index.html`, `public/`, `scripts/` | Arquitectura |
| `src/domain/**`, `src/db/**`, `src/lib/**`, `src/hooks/queries.ts`, `src/test/setup.ts` | Arquitectura (contrato: no se edita sin acordarlo) |
| `src/main.tsx`, `src/App.tsx`, `src/routes.tsx`, `src/app/OnboardingGate.tsx` | Arquitectura |
| `src/services/*.ts` (cuerpos) y sus `*.test.ts` | Agente de servicios — sin cambiar firmas ni tipos exportados |
| `src/app/AppShell.tsx`, resto de `src/app/**`, `src/styles/**`, `src/ui/**` (primitivas compartidas; el `ErrorBoundary` de la app es el de `src/ui`) | Agente de armazón y diseño |
| `src/pages/<nombre>/**` | El agente de esa página |
| `docs/CONTRATO.md` | Arquitectura |

Si necesitas algo de un archivo ajeno, no lo edites: anótalo en tu informe.
