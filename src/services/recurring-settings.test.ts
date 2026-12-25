import { db, resetDatabase } from '@/db/db';
import { DEFAULT_CATEGORIES } from '@/domain/constants';
import { archiveAccount, getAccountBalance, unarchiveAccount } from './accounts';
import { createDebt } from './debts';
import { createGoal } from './goals';
import {
  createRecurringRule,
  deleteRecurringRule,
  getRecurringRule,
  listDueRecurring,
  listRecurringRules,
  materializeAllDue,
  materializeNextOccurrence,
  materializeRecurring,
  setRecurringActive,
  skipNextOccurrence,
  updateRecurringRule,
} from './recurring';
import {
  completeOnboarding,
  getSettings,
  getStorageStatus,
  listMissingRates,
  listUsedCurrencies,
  removeExchangeRate,
  requestPersistentStorage,
  setBaseCurrency,
  setExchangeRate,
  updateSettings,
  wipeAllData,
} from './settings';
import { expectCode, FOOD, makeAccount, RENT, SALARY, snapshot } from './testkit';
import { listTransactions } from './transactions';

beforeEach(() => resetDatabase());

describe('recurrentes: alta y validación', () => {
  it('crea la regla con nextDate = startDate y plantilla normalizada', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 4_500, accountId: account.id, categoryId: RENT, note: ' Alquiler ', tags: ['Casa'] },
      frequency: 'monthly',
      startDate: '2026-01-31',
    });
    expect(rule).toMatchObject({
      frequency: 'monthly',
      interval: 1,
      startDate: '2026-01-31',
      nextDate: '2026-01-31',
      active: true,
      template: { type: 'expense', amount: 4_500, accountId: account.id, categoryId: RENT, note: 'Alquiler', tags: ['casa'] },
    });
    expect(rule).not.toHaveProperty('endDate');
    expect(await getRecurringRule(rule.id)).toEqual(rule);
    // Crear una regla no crea movimientos.
    expect(await db.transactions.count()).toBe(0);
  });

  it('valida calendario y plantilla como un movimiento real', async () => {
    const pen = await makeAccount();
    const usd = await makeAccount({ currency: 'USD' });
    const template = { type: 'expense' as const, amount: 100, accountId: pen.id };
    const base = { template, frequency: 'monthly' as const, startDate: '2026-01-01' };
    await expectCode(createRecurringRule({ ...base, frequency: 'daily' as 'weekly' }), 'VALIDATION');
    await expectCode(createRecurringRule({ ...base, interval: 0 }), 'VALIDATION');
    await expectCode(createRecurringRule({ ...base, interval: 1.5 }), 'VALIDATION');
    await expectCode(createRecurringRule({ ...base, startDate: '2026-02-30' }), 'VALIDATION');
    await expectCode(createRecurringRule({ ...base, endDate: '2025-12-31' }), 'VALIDATION');
    await expectCode(createRecurringRule({ ...base, template: { ...template, amount: 0 } }), 'VALIDATION');
    await expectCode(createRecurringRule({ ...base, template: { ...template, categoryId: SALARY } }), 'VALIDATION');
    await expectCode(createRecurringRule({ ...base, template: { ...template, accountId: 'nope' } }), 'NOT_FOUND');
    await expectCode(
      createRecurringRule({ ...base, template: { type: 'transfer', amount: 100, accountId: pen.id, toAccountId: usd.id } }),
      'VALIDATION',
    );
    await expectCode(
      createRecurringRule({ ...base, template: { type: 'transfer', amount: 100, accountId: pen.id, toAccountId: pen.id } }),
      'VALIDATION',
    );
    await archiveAccount(pen.id);
    await expectCode(createRecurringRule(base), 'ARCHIVED');
    expect(await db.recurringRules.count()).toBe(0);
  });
});

describe('recurrentes: ocurrencias vencidas', () => {
  it('una regla mensual del día 31 que salta varios periodos respeta los meses cortos', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 4_500, accountId: account.id, categoryId: RENT },
      frequency: 'monthly',
      startDate: '2026-01-31',
    });
    const due = await listDueRecurring('2026-06-15');
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({
      dueDates: ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'],
      hasMore: false,
    });
    // Listar no modifica nada.
    expect((await getRecurringRule(rule.id))?.nextDate).toBe('2026-01-31');

    const result = await materializeRecurring(rule.id, '2026-06-15');
    expect(result.created.map((tx) => tx.date)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
    expect(result.created.every((tx) => tx.recurringId === rule.id && tx.amount === 4_500 && tx.categoryId === RENT)).toBe(true);
    expect(new Set(result.created.map((tx) => tx.id)).size).toBe(5);
    expect(result.rule.nextDate).toBe('2026-06-30');
    expect(await getAccountBalance(account.id)).toBe(-22_500);
    expect(await listDueRecurring('2026-06-15')).toEqual([]);
    // Repetir no duplica.
    expect((await materializeRecurring(rule.id, '2026-06-15')).created).toEqual([]);
    expect(await db.transactions.count()).toBe(5);
  });

  it('año bisiesto: el día 29, 30 y 31 caen en el último día de febrero', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 1, accountId: account.id },
      frequency: 'monthly',
      startDate: '2027-12-30',
    });
    const { created } = await materializeRecurring(rule.id, '2028-03-30');
    expect(created.map((tx) => tx.date)).toEqual(['2027-12-30', '2028-01-30', '2028-02-29', '2028-03-30']);
    const yearly = await createRecurringRule({
      template: { type: 'expense', amount: 1, accountId: account.id },
      frequency: 'yearly',
      startDate: '2028-02-29',
    });
    expect((await materializeRecurring(yearly.id, '2032-03-01')).created.map((tx) => tx.date)).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ]);
  });

  it('semanal, quincenal y con intervalo', async () => {
    const account = await makeAccount();
    const template = { type: 'income' as const, amount: 10, accountId: account.id };
    const weekly = await createRecurringRule({ template, frequency: 'weekly', startDate: '2026-02-23' });
    const biweekly = await createRecurringRule({ template, frequency: 'biweekly', startDate: '2026-02-23' });
    const everyThreeMonths = await createRecurringRule({ template, frequency: 'monthly', interval: 3, startDate: '2025-11-30' });
    expect((await materializeRecurring(weekly.id, '2026-03-16')).created.map((tx) => tx.date)).toEqual([
      '2026-02-23',
      '2026-03-02',
      '2026-03-09',
      '2026-03-16',
    ]);
    expect((await materializeRecurring(biweekly.id, '2026-03-22')).created.map((tx) => tx.date)).toEqual(['2026-02-23', '2026-03-09']);
    expect((await materializeRecurring(everyThreeMonths.id, '2026-09-01')).created.map((tx) => tx.date)).toEqual([
      '2025-11-30',
      '2026-02-28',
      '2026-05-30',
      '2026-08-30',
    ]);
  });

  it('respeta endDate y se desactiva sola al agotarse', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: account.id },
      frequency: 'monthly',
      startDate: '2026-01-15',
      endDate: '2026-03-15',
    });
    expect((await listDueRecurring('2026-12-31'))[0]?.dueDates).toEqual(['2026-01-15', '2026-02-15', '2026-03-15']);
    const result = await materializeRecurring(rule.id, '2026-12-31');
    expect(result.created).toHaveLength(3);
    expect(result.rule).toMatchObject({ active: false, nextDate: '2026-04-15' });
    expect(await listDueRecurring('2026-12-31')).toEqual([]);
    await expectCode(materializeRecurring(rule.id, '2026-12-31'), 'VALIDATION');
    await expectCode(setRecurringActive(rule.id, true, '2026-12-31'), 'VALIDATION');
    // Ampliando la fecha de fin se puede reanudar.
    await updateRecurringRule(rule.id, { endDate: null });
    expect(await setRecurringActive(rule.id, true, '2026-05-01')).toMatchObject({ active: true, nextDate: '2026-05-15' });
  });

  it('limita a 60 ocurrencias por llamada y avisa de que quedan más', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 1, accountId: account.id },
      frequency: 'weekly',
      startDate: '2024-01-01',
    });
    const [due] = await listDueRecurring('2026-01-01');
    expect(due?.dueDates).toHaveLength(60);
    expect(due?.hasMore).toBe(true);
    const first = await materializeRecurring(rule.id, '2026-01-01');
    expect(first.created).toHaveLength(60);
    expect(first.rule.nextDate).toBe('2025-02-24');
    const second = await materializeRecurring(rule.id, '2026-01-01');
    // 2024-01-01 … 2025-12-29 son 105 lunes.
    expect(second.created).toHaveLength(45);
    expect(second.rule.nextDate).toBe('2026-01-05');
    expect(await db.transactions.count()).toBe(105);
    expect(await getAccountBalance(account.id)).toBe(-105);
  });

  it('transferencia recurrente entre monedas conserva el contravalor', async () => {
    const pen = await makeAccount({ openingBalance: 100_000 });
    const usd = await makeAccount({ currency: 'USD' });
    const rule = await createRecurringRule({
      template: { type: 'transfer', amount: 37_500, accountId: pen.id, toAccountId: usd.id, toAmount: 10_000 },
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    await materializeRecurring(rule.id, '2026-02-01');
    expect(await getAccountBalance(pen.id)).toBe(25_000);
    expect(await getAccountBalance(usd.id)).toBe(20_000);
  });

  it('si la plantilla dejó de ser válida no crea nada', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: account.id },
      frequency: 'monthly',
      startDate: '2026-01-01',
    });
    // Archivar la cuenta pausa la regla.
    await archiveAccount(account.id);
    expect((await getRecurringRule(rule.id))?.active).toBe(false);
    await expectCode(materializeRecurring(rule.id, '2026-06-01'), 'VALIDATION');
    // Aunque la regla figurase activa (p. ej. datos importados), la plantilla se revalida.
    await db.recurringRules.update(rule.id, { active: true });
    const before = await snapshot();
    await expectCode(materializeRecurring(rule.id, '2026-06-01'), 'ARCHIVED');
    await expectCode(materializeNextOccurrence(rule.id), 'ARCHIVED');
    expect(await snapshot()).toEqual(before);
    await expectCode(materializeRecurring('nope'), 'NOT_FOUND');
    await expectCode(materializeRecurring(rule.id, 'hoy'), 'VALIDATION');
  });

  it('materializeAllDue procesa cada regla por separado e informa de las que fallan', async () => {
    const good = await makeAccount();
    const bad = await makeAccount({ name: 'Cerrada' });
    const template = { type: 'expense' as const, amount: 100 };
    const okRule = await createRecurringRule({ template: { ...template, accountId: good.id }, frequency: 'monthly', startDate: '2026-01-01' });
    const badRule = await createRecurringRule({ template: { ...template, accountId: bad.id }, frequency: 'monthly', startDate: '2026-01-10' });
    const paused = await createRecurringRule({ template: { ...template, accountId: good.id }, frequency: 'monthly', startDate: '2026-01-01', active: false });
    const future = await createRecurringRule({ template: { ...template, accountId: good.id }, frequency: 'monthly', startDate: '2026-09-01' });
    await archiveAccount(bad.id);
    await db.recurringRules.update(badRule.id, { active: true });

    expect((await listDueRecurring('2026-03-05')).map((item) => item.rule.id)).toEqual([okRule.id, badRule.id]);
    const result = await materializeAllDue('2026-03-05');
    expect(result.created.map((tx) => tx.date)).toEqual(['2026-01-01', '2026-02-01', '2026-03-01']);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]?.ruleId).toBe(badRule.id);
    expect(result.failed[0]?.message).toContain('Cerrada');
    expect((await getRecurringRule(badRule.id))?.nextDate).toBe('2026-01-10');
    expect((await getRecurringRule(paused.id))?.nextDate).toBe('2026-01-01');
    expect((await getRecurringRule(future.id))?.nextDate).toBe('2026-09-01');
    expect(await materializeAllDue('2026-03-05')).toMatchObject({ created: [] });
  });
});

describe('recurrentes: próxima ocurrencia, saltar, pausar', () => {
  it('registra solo la próxima con importe, fecha y nota de esta vez', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 8_000, accountId: account.id, categoryId: FOOD, note: 'Luz' },
      frequency: 'monthly',
      startDate: '2026-01-31',
    });
    const first = await materializeNextOccurrence(rule.id, { amount: 9_150, date: '2026-02-02', note: 'Luz enero' });
    expect(first.created).toHaveLength(1);
    expect(first.created[0]).toMatchObject({ amount: 9_150, date: '2026-02-02', note: 'Luz enero', recurringId: rule.id, categoryId: FOOD });
    // La regla avanza según su calendario, no según la fecha real; la plantilla no cambia.
    expect(first.rule.nextDate).toBe('2026-02-28');
    expect(first.rule.template.amount).toBe(8_000);
    const second = await materializeNextOccurrence(rule.id);
    expect(second.created[0]).toMatchObject({ amount: 8_000, date: '2026-02-28', note: 'Luz' });
    expect(second.rule.nextDate).toBe('2026-03-31');
    await expectCode(materializeNextOccurrence(rule.id, { amount: 0 }), 'VALIDATION');
    await expectCode(materializeNextOccurrence(rule.id, { date: '2026-13-01' }), 'VALIDATION');
    expect(await db.transactions.count()).toBe(2);
  });

  it('saltar avanza sin crear movimiento; en pausa no se puede registrar ni saltar', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: account.id },
      frequency: 'monthly',
      startDate: '2026-01-31',
      endDate: '2026-02-28',
    });
    expect((await skipNextOccurrence(rule.id)).nextDate).toBe('2026-02-28');
    const last = await skipNextOccurrence(rule.id);
    expect(last).toMatchObject({ nextDate: '2026-03-31', active: false });
    expect(await db.transactions.count()).toBe(0);
    await expectCode(skipNextOccurrence(rule.id), 'VALIDATION');
    await expectCode(materializeNextOccurrence(rule.id), 'VALIDATION');
    await expectCode(skipNextOccurrence('nope'), 'NOT_FOUND');
  });

  it('al reanudar no se generan las ocurrencias de la pausa', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: account.id },
      frequency: 'monthly',
      startDate: '2026-01-31',
    });
    expect((await setRecurringActive(rule.id, false)).active).toBe(false);
    expect(await listDueRecurring('2026-06-15')).toEqual([]);
    const resumed = await setRecurringActive(rule.id, true, '2026-06-15');
    expect(resumed).toMatchObject({ active: true, nextDate: '2026-06-30' });
    // Reanudar una activa no toca nada; el día exacto de la ocurrencia cuenta.
    expect(await setRecurringActive(rule.id, true, '2027-01-01')).toEqual(resumed);
    await setRecurringActive(rule.id, false);
    expect((await setRecurringActive(rule.id, true, '2026-07-31')).nextDate).toBe('2026-07-31');
    // Nunca retrocede.
    await setRecurringActive(rule.id, false);
    expect((await setRecurringActive(rule.id, true, '2026-01-01')).nextDate).toBe('2026-07-31');

    await setRecurringActive(rule.id, false);
    await archiveAccount(account.id);
    await expectCode(setRecurringActive(rule.id, true, '2026-08-01'), 'ARCHIVED');
    await unarchiveAccount(account.id);
    await expect(setRecurringActive(rule.id, true, '2026-08-01')).resolves.toMatchObject({ active: true });
    await expectCode(setRecurringActive('nope', true), 'NOT_FOUND');
  });

  it('editar el calendario recalcula nextDate sin regenerar el pasado', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 100, accountId: account.id },
      frequency: 'monthly',
      startDate: '2026-01-31',
    });
    await materializeRecurring(rule.id, '2026-03-01');
    expect((await getRecurringRule(rule.id))?.nextDate).toBe('2026-03-31');
    // Mismo calendario: no cambia.
    expect((await updateRecurringRule(rule.id, { template: { type: 'expense', amount: 250, accountId: account.id } })).nextDate).toBe('2026-03-31');
    expect((await getRecurringRule(rule.id))?.template.amount).toBe(250);
    // Nuevo día de inicio: primera ocurrencia del nuevo calendario ≥ la anterior.
    expect((await updateRecurringRule(rule.id, { startDate: '2026-01-15' })).nextDate).toBe('2026-04-15');
    expect((await updateRecurringRule(rule.id, { frequency: 'weekly', startDate: '2026-04-15' })).nextDate).toBe('2026-04-15');
    expect((await updateRecurringRule(rule.id, { interval: 2 })).nextDate).toBe('2026-04-15');
    // Una fecha de fin anterior a la próxima ocurrencia la desactiva.
    expect(await updateRecurringRule(rule.id, { endDate: '2026-04-20' })).toMatchObject({ active: true, endDate: '2026-04-20' });
    await updateRecurringRule(rule.id, { endDate: null });
    expect((await skipNextOccurrence(rule.id)).nextDate).toBe('2026-04-29');
    expect(await updateRecurringRule(rule.id, { endDate: '2026-04-20' })).toMatchObject({ active: false, endDate: '2026-04-20' });
    await expectCode(updateRecurringRule(rule.id, { endDate: '2026-01-01' }), 'VALIDATION');
    await expectCode(updateRecurringRule(rule.id, { interval: 0 }), 'VALIDATION');
    await expectCode(updateRecurringRule('nope', { interval: 2 }), 'NOT_FOUND');
    expect(await db.transactions.count()).toBe(2);
  });

  it('borrar la regla conserva sus movimientos sin recurringId', async () => {
    const account = await makeAccount();
    const rule = await createRecurringRule({ template: { type: 'expense', amount: 100, accountId: account.id }, frequency: 'monthly', startDate: '2026-01-01' });
    const other = await createRecurringRule({ template: { type: 'expense', amount: 7, accountId: account.id }, frequency: 'monthly', startDate: '2026-01-01' });
    await materializeRecurring(rule.id, '2026-03-01');
    await materializeRecurring(other.id, '2026-01-01');
    await deleteRecurringRule(rule.id);
    const rows = await listTransactions();
    expect(rows).toHaveLength(4);
    expect(rows.filter((tx) => tx.recurringId !== undefined).map((tx) => tx.recurringId)).toEqual([other.id]);
    expect(rows.filter((tx) => tx.amount === 100).every((tx) => !('recurringId' in tx))).toBe(true);
    expect(await getAccountBalance(account.id)).toBe(-307);
    await expectCode(deleteRecurringRule(rule.id), 'NOT_FOUND');
  });

  it('lista activas por próxima fecha y pausadas al final', async () => {
    const account = await makeAccount();
    const template = { type: 'expense' as const, amount: 1, accountId: account.id };
    const late = await createRecurringRule({ template, frequency: 'monthly', startDate: '2026-05-01' });
    const paused = await createRecurringRule({ template, frequency: 'monthly', startDate: '2026-01-01', active: false });
    const soon = await createRecurringRule({ template, frequency: 'monthly', startDate: '2026-02-01' });
    expect((await listRecurringRules()).map((rule) => rule.id)).toEqual([soon.id, late.id, paused.id]);
    expect((await listRecurringRules({ includeInactive: false })).map((rule) => rule.id)).toEqual([soon.id, late.id]);
  });

  it('una regla ligada a una deuda genera pagos de esa deuda', async () => {
    const account = await makeAccount();
    const debt = await createDebt({ name: 'Banco', direction: 'i_owe', principal: 30_000, currency: 'PEN', startDate: '2026-01-01' });
    const rule = await createRecurringRule({
      template: { type: 'expense', amount: 10_000, accountId: account.id, debtId: debt.id },
      frequency: 'monthly',
      startDate: '2026-01-05',
    });
    const { created } = await materializeRecurring(rule.id, '2026-02-10');
    expect(created.every((tx) => tx.debtId === debt.id)).toBe(true);
    expect((await listTransactions({ debtId: debt.id })).length).toBe(2);
  });
});

describe('ajustes', () => {
  it('parte de los valores por defecto y solo cambia lo que se pide', async () => {
    const initial = await getSettings();
    expect(initial).toMatchObject({ baseCurrency: 'PEN', locale: 'es-PE', theme: 'system', exchangeRates: {}, onboardingDone: false });
    expect(await updateSettings({ theme: 'dark' })).toMatchObject({ theme: 'dark', locale: 'es-PE' });
    expect(await updateSettings({ locale: 'es-es' })).toMatchObject({ theme: 'dark', locale: 'es-ES' });
    expect((await completeOnboarding()).onboardingDone).toBe(true);
    expect(await getSettings()).toMatchObject({ theme: 'dark', locale: 'es-ES', onboardingDone: true });
    await expectCode(updateSettings({ theme: 'sepia' as 'dark' }), 'VALIDATION');
    await expectCode(updateSettings({ locale: 'no es un locale' }), 'VALIDATION');
    await expectCode(updateSettings({ locale: '' }), 'VALIDATION');
    expect(await db.settings.count()).toBe(1);
  });

  it('getSettings no escribe aunque falte la fila', async () => {
    await db.settings.clear();
    expect(await getSettings()).toMatchObject({ baseCurrency: 'PEN' });
    expect(await db.settings.count()).toBe(0);
  });

  it('guarda tipos de cambio normalizados y rechaza los inválidos', async () => {
    expect((await setExchangeRate('USD', '3,750')).exchangeRates).toEqual({ USD: '3.75' });
    expect((await setExchangeRate('EUR', '4.12345678')).exchangeRates).toEqual({ USD: '3.75', EUR: '4.12345678' });
    expect((await setExchangeRate('USD', '3.8')).exchangeRates.USD).toBe('3.8');
    for (const bad of ['0', '-1', 'abc', '', '1.123456789', '1e3']) {
      await expectCode(setExchangeRate('USD', bad), 'VALIDATION');
    }
    await expectCode(setExchangeRate('PEN', '1'), 'VALIDATION');
    await expectCode(setExchangeRate('usd', '1'), 'VALIDATION');
    await expectCode(setExchangeRate('DOLAR', '1'), 'VALIDATION');
    expect((await removeExchangeRate('EUR')).exchangeRates).toEqual({ USD: '3.8' });
    expect((await removeExchangeRate('GBP')).exchangeRates).toEqual({ USD: '3.8' });
  });

  it('cambiar la moneda base deriva los tipos a partir de los actuales', async () => {
    await setExchangeRate('USD', '4');
    await setExchangeRate('EUR', '5');
    await setExchangeRate('CLP', '0.004');
    const next = await setBaseCurrency('USD');
    expect(next.baseCurrency).toBe('USD');
    expect(next.exchangeRates).toEqual({ PEN: '0.25', EUR: '1.25', CLP: '0.001' });
    // Misma base sin tipos explícitos: no cambia nada.
    expect((await setBaseCurrency('USD')).exchangeRates).toEqual(next.exchangeRates);
  });

  it('la derivación redondea a 8 decimales', async () => {
    await setExchangeRate('USD', '3');
    await setExchangeRate('EUR', '4');
    const next = await setBaseCurrency('USD');
    expect(next.exchangeRates).toEqual({ PEN: '0.33333333', EUR: '1.33333333' });
  });

  it('sin tipo para la nueva base los tipos quedan vacíos; con rates explícitos se reemplazan', async () => {
    await setExchangeRate('USD', '3.75');
    expect((await setBaseCurrency('EUR')).exchangeRates).toEqual({});
    const explicit = await setBaseCurrency('PEN', { USD: '3,70', EUR: '4', PEN: '1' });
    expect(explicit).toMatchObject({ baseCurrency: 'PEN', exchangeRates: { USD: '3.7', EUR: '4' } });
    const before = await getSettings();
    await expectCode(setBaseCurrency('USD', { EUR: '0' }), 'VALIDATION');
    await expectCode(setBaseCurrency('USD', { euro: '1' }), 'VALIDATION');
    await expectCode(setBaseCurrency('dólar'), 'VALIDATION');
    expect(await getSettings()).toEqual(before);
  });

  it('lista las monedas en uso y las que no tienen tipo de cambio', async () => {
    expect(await listUsedCurrencies()).toEqual(['PEN']);
    expect(await listMissingRates()).toEqual([]);
    await makeAccount({ currency: 'USD' });
    await makeAccount({ currency: 'USD' });
    await createGoal({ name: 'Meta', targetAmount: 1, currency: 'EUR', color: '#2f6f4f' });
    await createDebt({ name: 'Deuda', direction: 'i_owe', principal: 1, currency: 'CLP', startDate: '2026-01-01' });
    expect(await listUsedCurrencies()).toEqual(['PEN', 'CLP', 'EUR', 'USD']);
    expect(await listMissingRates()).toEqual(['CLP', 'EUR', 'USD']);
    await setExchangeRate('USD', '3.75');
    expect(await listMissingRates()).toEqual(['CLP', 'EUR']);
  });

  it('wipeAllData deja la app como recién instalada', async () => {
    const account = await makeAccount();
    await createRecurringRule({ template: { type: 'expense', amount: 1, accountId: account.id }, frequency: 'monthly', startDate: '2026-01-01' });
    await setExchangeRate('USD', '3.75');
    await completeOnboarding();
    await wipeAllData();
    expect(await db.accounts.count()).toBe(0);
    expect(await db.recurringRules.count()).toBe(0);
    expect(await db.categories.count()).toBe(DEFAULT_CATEGORIES.length);
    expect(await getSettings()).toMatchObject({ baseCurrency: 'PEN', exchangeRates: {}, onboardingDone: false });
  });

  it('el estado del almacenamiento nunca lanza, haya o no soporte', async () => {
    const status = await getStorageStatus();
    expect(typeof status.supported).toBe('boolean');
    expect(typeof (await requestPersistentStorage())).toBe('boolean');

    vi.stubGlobal('navigator', {
      storage: {
        persisted: () => Promise.resolve(false),
        persist: () => Promise.resolve(true),
        estimate: () => Promise.resolve({ usage: 1_024, quota: 4_096 }),
      },
    });
    expect(await getStorageStatus()).toEqual({ supported: true, persisted: false, usage: 1_024, quota: 4_096 });
    expect(await requestPersistentStorage()).toBe(true);
    vi.stubGlobal('navigator', { storage: { persisted: () => Promise.reject(new Error('x')) } });
    expect(await getStorageStatus()).toEqual({ supported: false, persisted: false, usage: null, quota: null });
    expect(await requestPersistentStorage()).toBe(false);
    vi.unstubAllGlobals();
  });
});
