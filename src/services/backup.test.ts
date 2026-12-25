import { db, resetDatabase } from '@/db/db';
import { getAccountBalances } from './accounts';
import {
  BACKUP_APP_ID,
  BACKUP_FORMAT_VERSION,
  PBKDF2_ITERATIONS,
  countBackupRows,
  createBackupFile,
  markBackupExported,
  decryptText,
  encryptText,
  exportBackup,
  importBackup,
  isEncryptedBackup,
  parseBackup,
  serializeBackup,
  type BackupFile,
} from './backup';
import { setBudget } from './budgets';
import { createCategory } from './categories';
import { createDebt, registerDebtPayment } from './debts';
import { addContribution, createGoal } from './goals';
import { createRecurringRule, materializeRecurring } from './recurring';
import { completeOnboarding, getSettings, setExchangeRate, updateSettings } from './settings';
import { expectCode, FOOD, makeAccount, RENT, SALARY, snapshot } from './testkit';
import { createTransaction, createTransfer } from './transactions';

beforeEach(() => resetDatabase());

const PASSWORD = 'correcta-y-larga';

/** Datos variados que tocan TODAS las tablas y todos los tipos de vínculo. */
async function seedEverything() {
  await completeOnboarding();
  await updateSettings({ theme: 'dark' });
  await setExchangeRate('USD', '3.75');
  const bank = await makeAccount({ name: 'Banco', openingBalance: 250_000 });
  const savings = await makeAccount({ name: 'Ahorros', type: 'savings' });
  const usd = await makeAccount({ name: 'Dólares', currency: 'USD', openingBalance: 12_345 });
  const card = await makeAccount({ name: 'Tarjeta', type: 'credit_card', creditLimit: 500_000, closingDay: 31, dueDay: 15 });
  const pets = await createCategory({ name: 'Mascotas', kind: 'expense', color: '#3566a8', icon: 'paw-print' });
  await createTransaction({ type: 'income', date: '2026-01-05', amount: 500_000, accountId: bank.id, categoryId: SALARY, note: 'Sueldo "enero"', tags: ['fijo'] });
  await createTransaction({ type: 'expense', date: '2026-01-06', amount: 1_999, accountId: card.id, categoryId: pets.id, note: 'Ñandú — café ☕' });
  await createTransaction({ type: 'expense', date: '2026-01-07', amount: 1, accountId: bank.id });
  await createTransfer({ date: '2026-01-08', amount: 37_500, fromAccountId: bank.id, toAccountId: usd.id, toAmount: 10_000 });
  await setBudget({ categoryId: FOOD, month: '2026-01', amount: 60_000 });
  await setBudget({ categoryId: pets.id, month: '2026-01', amount: 10_000 });
  const goal = await createGoal({ name: 'Viaje', targetAmount: 300_000, currency: 'PEN', accountId: savings.id, targetDate: '2026-12-31', color: '#2f6f4f' });
  await addContribution({ goalId: goal.id, date: '2026-01-09', amount: 20_000, transfer: { counterAccountId: bank.id } });
  await addContribution({ goalId: goal.id, date: '2026-01-10', amount: -500, note: 'ajuste' });
  const debt = await createDebt(
    { name: 'Préstamo', direction: 'i_owe', principal: 100_000, currency: 'PEN', startDate: '2026-01-01', annualRatePct: 12.5, dueDate: '2026-12-31' },
    { recordInitialMovement: { accountId: bank.id } },
  );
  await registerDebtPayment({ debtId: debt.id, accountId: bank.id, date: '2026-01-15', amount: 10_000 });
  const rule = await createRecurringRule({
    template: { type: 'expense', amount: 150_000, accountId: bank.id, categoryId: RENT, note: 'Alquiler' },
    frequency: 'monthly',
    startDate: '2026-01-31',
    endDate: '2026-12-31',
  });
  await materializeRecurring(rule.id, '2026-02-28');
  await createRecurringRule({
    template: { type: 'transfer', amount: 5_000, accountId: bank.id, toAccountId: savings.id, goalId: goal.id },
    frequency: 'biweekly',
    interval: 2,
    startDate: '2026-03-01',
    active: false,
  });
  return { bank, savings, usd, card, pets, goal, debt, rule };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('copia: exportación', () => {
  it('incluye todas las tablas y los ajustes, sin modificar nada', async () => {
    await seedEverything();
    const before = await snapshot();
    const backup = await exportBackup();
    expect(await snapshot()).toEqual(before);
    expect(backup).toMatchObject({ app: BACKUP_APP_ID, formatVersion: BACKUP_FORMAT_VERSION });
    expect(Number.isNaN(Date.parse(backup.exportedAt))).toBe(false);
    const counts = countBackupRows(backup);
    for (const table of ['accounts', 'categories', 'transactions', 'budgets', 'goals', 'goalContributions', 'debts', 'recurringRules'] as const) {
      expect(counts[table]).toBe(before[table]?.length);
      expect(counts[table]).toBeGreaterThan(0);
      expect([...backup.data[table]].sort(byId)).toEqual([...(before[table] as Array<{ id: string }>)].sort(byId));
    }
    expect(backup.data.settings).toEqual(await getSettings());
  });

  it('createBackupFile sugiere un nombre y NO anota la exportación hasta que se confirma', async () => {
    await seedEverything();
    const { filename, content, exportedAt } = await createBackupFile();
    expect(filename).toMatch(/^organizador-financiero-\d{4}-\d{2}-\d{2}\.json$/);
    const parsed = await parseBackup(content);
    expect(exportedAt).toBe(parsed.exportedAt);
    expect(isEncryptedBackup(content)).toBe(false);
    // La descarga aún no ha ocurrido: nada indica que exista una copia.
    expect((await getSettings()).lastBackupAt).toBeNull();
    await markBackupExported(exportedAt);
    expect((await getSettings()).lastBackupAt).toBe(parsed.exportedAt);
    await expectCode(markBackupExported('ayer'), 'VALIDATION');
  });
});

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

describe('copia: ida y vuelta', () => {
  it('exportar → texto → leer → reemplazar deja exactamente los mismos datos', async () => {
    await seedEverything();
    const original = await exportBackup();
    const balances = await getAccountBalances({ includeArchived: true });
    const text = await serializeBackup(original);

    await resetDatabase();
    await makeAccount({ name: 'Basura que debe desaparecer' });
    await setBudget({ categoryId: FOOD, month: '2030-01', amount: 1 });

    const parsed = await parseBackup(text);
    expect(parsed).toEqual(original);
    const summary = await importBackup(parsed, 'replace');
    expect(summary).toMatchObject({ mode: 'replace', settingsReplaced: true });
    expect(summary.added).toEqual(countBackupRows(original));
    expect(Object.values(summary.updated).every((count) => count === 0)).toBe(true);

    const again = await exportBackup();
    expect(again.data).toEqual(original.data);
    expect(await getAccountBalances({ includeArchived: true })).toEqual(balances);
    // Segunda vuelta: idempotente.
    await importBackup(await parseBackup(await serializeBackup(again)), 'replace');
    expect((await exportBackup()).data).toEqual(original.data);
  });

  it('reemplazar marca el primer uso como hecho aunque la copia no lo tuviera', async () => {
    const account = await makeAccount();
    await createTransaction({ type: 'income', date: '2026-01-01', amount: 5, accountId: account.id });
    const backup = await exportBackup();
    expect(backup.data.settings.onboardingDone).toBe(false);
    await resetDatabase();
    await importBackup(backup, 'replace');
    expect((await getSettings()).onboardingDone).toBe(true);
    expect(await db.transactions.count()).toBe(1);
  });

  it('fusionar sobre una base vacía equivale a restaurar los datos', async () => {
    await seedEverything();
    const original = await exportBackup();
    await resetDatabase();
    const summary = await importBackup(original, 'merge');
    expect(summary.settingsReplaced).toBe(false);
    // Las categorías por defecto ya existían: se sobrescriben; el resto se añade.
    expect(summary.added.accounts).toBe(original.data.accounts.length);
    expect(summary.added.categories).toBe(1);
    expect(summary.updated.categories).toBe(original.data.categories.length - 1);
    const merged = await exportBackup();
    for (const table of ['accounts', 'categories', 'transactions', 'budgets', 'goals', 'goalContributions', 'debts', 'recurringRules'] as const) {
      expect([...merged.data[table]].sort(byId)).toEqual([...original.data[table]].sort(byId));
    }
    // Los ajustes propios se conservan; solo se añaden los tipos de cambio que faltaban.
    expect(merged.data.settings).toMatchObject({ theme: 'system', onboardingDone: false, exchangeRates: { USD: '3.75' } });
  });

  it('fusionar conserva lo actual, sobrescribe por id y descarta presupuestos en conflicto', async () => {
    const { bank } = await seedEverything();
    const backup = await exportBackup();

    // Cambios posteriores a la copia.
    await db.accounts.update(bank.id, { name: 'Banco renombrado' });
    const extra = await makeAccount({ name: 'Cuenta nueva' });
    const extraTx = await createTransaction({ type: 'income', date: '2026-03-01', amount: 777, accountId: extra.id });
    await setExchangeRate('USD', '3.9');
    await setExchangeRate('EUR', '4.2');
    // El presupuesto de Alimentación de enero se recrea con otro id: choca con el de la copia.
    const oldBudget = backup.data.budgets.find((budget) => budget.categoryId === FOOD);
    await db.budgets.delete(oldBudget?.id ?? '');
    const newBudget = await setBudget({ categoryId: FOOD, month: '2026-01', amount: 99_999 });

    const summary = await importBackup(backup, 'merge');
    expect(summary.skipped.budgets).toBe(1);
    expect(summary.updated.budgets).toBe(1);
    expect(summary.added.budgets).toBe(0);
    expect(summary.updated.accounts).toBe(backup.data.accounts.length);
    expect(summary.added.transactions).toBe(0);
    expect(summary.updated.transactions).toBe(backup.data.transactions.length);

    expect((await db.accounts.get(bank.id))?.name).toBe('Banco');
    expect(await db.accounts.get(extra.id)).toEqual(extra);
    expect(await db.transactions.get(extraTx.id)).toEqual(extraTx);
    expect(await db.transactions.count()).toBe(backup.data.transactions.length + 1);
    const foodBudgets = await db.budgets.where('[categoryId+month]').equals([FOOD, '2026-01']).toArray();
    expect(foodBudgets).toEqual([newBudget]);
    // Los tipos de cambio actuales mandan.
    expect((await getSettings()).exchangeRates).toEqual({ USD: '3.9', EUR: '4.2' });
  });

  it('fusionar no añade tipos de cambio si la moneda base es distinta', async () => {
    await setExchangeRate('USD', '3.75');
    const backup = await exportBackup();
    const other = clone(backup);
    other.data.settings.baseCurrency = 'EUR';
    other.data.settings.exchangeRates = { GBP: '1.2' };
    await importBackup(other, 'merge');
    expect(await getSettings()).toMatchObject({ baseCurrency: 'PEN', exchangeRates: { USD: '3.75' } });
  });

  it('fusionar se revierte entero si dejaría referencias rotas', async () => {
    const account = await makeAccount();
    const category = await createCategory({ name: 'Temporal', kind: 'expense', color: '#3566a8', icon: 'tag' });
    await createTransaction({ type: 'expense', date: '2026-01-01', amount: 5, accountId: account.id, categoryId: category.id });
    // La copia trae esa misma categoría convertida en categoría de ingresos:
    // por sí sola es coherente, pero rompería el gasto que ya existe.
    const backup = await exportBackup();
    const conflicting = clone(backup);
    conflicting.data.transactions = [];
    conflicting.data.categories = conflicting.data.categories.map((item) =>
      item.id === category.id ? { ...item, kind: 'income' as const } : item,
    );
    conflicting.data.accounts.push({ ...account, id: 'cuenta-extra', name: 'Extra' });
    const before = await snapshot();
    await expectCode(importBackup(conflicting, 'merge'), 'INVALID_BACKUP');
    expect(await snapshot()).toEqual(before);
  });
});

describe('copia: archivos inválidos (no se toca la base)', () => {
  async function validText(): Promise<{ text: string; backup: BackupFile }> {
    await seedEverything();
    const backup = await exportBackup();
    return { text: await serializeBackup(backup), backup };
  }

  it('rechaza lo que no es una copia de esta app', async () => {
    const { backup } = await validText();
    const before = await snapshot();
    for (const text of ['', '   ', 'no es json', '{"cortado": ', '[]', 'null', '42', '"texto"', '{}', '{"app":"otra-app","formatVersion":1,"data":{}}']) {
      await expectCode(parseBackup(text), 'INVALID_BACKUP');
    }
    await expectCode(parseBackup(JSON.stringify({ ...backup, formatVersion: undefined })), 'INVALID_BACKUP');
    await expectCode(parseBackup(JSON.stringify({ ...backup, formatVersion: '1' })), 'INVALID_BACKUP');
    await expectCode(parseBackup(JSON.stringify({ ...backup, formatVersion: 0 })), 'INVALID_BACKUP');
    await expectCode(parseBackup(JSON.stringify({ ...backup, data: undefined })), 'INVALID_BACKUP');
    expect(await snapshot()).toEqual(before);
  });

  it('una versión más nueva da un error propio', async () => {
    const { backup } = await validText();
    await expect(parseBackup(JSON.stringify({ ...backup, formatVersion: 2 }))).rejects.toMatchObject({
      code: 'UNSUPPORTED_VERSION',
      message: expect.stringContaining('versión más nueva'),
    });
    await expectCode(parseBackup(JSON.stringify({ ...backup, formatVersion: 99, data: 'da igual' })), 'UNSUPPORTED_VERSION');
  });

  type Mutation = [label: string, mutate: (backup: BackupFile) => void];
  const mutations: Mutation[] = [
    ['importe decimal', (b) => void ((b.data.transactions[0] as { amount: number }).amount = 10.5)],
    ['importe negativo', (b) => void ((b.data.transactions[0] as { amount: number }).amount = -5)],
    ['importe como texto', (b) => void ((b.data.transactions[0] as { amount: unknown }).amount = '100')],
    ['fecha imposible', (b) => void ((b.data.transactions[0] as { date: string }).date = '2026-02-30')],
    ['tipo desconocido', (b) => void ((b.data.transactions[0] as { type: string }).type = 'regalo')],
    ['falta una tabla', (b) => void delete (b.data as Partial<BackupFile['data']>).debts],
    ['tabla que no es lista', (b) => void ((b.data as { goals: unknown }).goals = {})],
    ['falta un campo obligatorio', (b) => void delete (b.data.accounts[0] as { currency?: string }).currency],
    ['mes de presupuesto inválido', (b) => void ((b.data.budgets[0] as { month: string }).month = '2026-13')],
    ['tipo de cambio inválido', (b) => void (b.data.settings.exchangeRates = { USD: 'abc' })],
    ['id duplicado', (b) => void b.data.accounts.push(clone(b.data.accounts[0]) as BackupFile['data']['accounts'][number])],
    ['movimiento de una cuenta inexistente', (b) => void ((b.data.transactions[0] as { accountId: string }).accountId = 'fantasma')],
    ['categoría inexistente', (b) => void ((b.data.budgets[0] as { categoryId: string }).categoryId = 'fantasma')],
    ['aporte de una meta inexistente', (b) => void ((b.data.goalContributions[0] as { goalId: string }).goalId = 'fantasma')],
    ['regla con cuenta inexistente', (b) => void ((b.data.recurringRules[0] as { template: { accountId: string } }).template.accountId = 'fantasma')],
    ['presupuesto repetido', (b) => void b.data.budgets.push({ ...(b.data.budgets[0] as BackupFile['data']['budgets'][number]), id: 'otro-id' })],
    [
      'transferencia a la misma cuenta',
      (b) => {
        const transfer = b.data.transactions.find((tx) => tx.type === 'transfer');
        if (transfer) transfer.toAccountId = transfer.accountId;
      },
    ],
  ];

  it.each(mutations)('copia corrupta: %s', async (_label, mutate) => {
    const { backup } = await validText();
    const corrupt = clone(backup);
    mutate(corrupt);
    await resetDatabase();
    const keep = await makeAccount({ name: 'Mis datos actuales' });
    await createTransaction({ type: 'income', date: '2026-05-05', amount: 123, accountId: keep.id });
    const before = await snapshot();

    await expectCode(parseBackup(JSON.stringify(corrupt)), 'INVALID_BACKUP');
    // Aunque alguien se salte parseBackup, importBackup vuelve a validar antes de escribir.
    await expectCode(importBackup(corrupt, 'replace'), 'INVALID_BACKUP');
    await expectCode(importBackup(corrupt, 'merge'), 'INVALID_BACKUP');
    expect(await snapshot()).toEqual(before);
  });

  it('modo desconocido y fallo a mitad de escritura no dejan nada a medias', async () => {
    const { backup } = await validText();
    await resetDatabase();
    const keep = await makeAccount({ name: 'Mis datos actuales' });
    const before = await snapshot();
    await expectCode(importBackup(backup, 'append' as 'merge'), 'VALIDATION');

    for (const mode of ['replace', 'merge'] as const) {
      // Fallo simulado al escribir una tabla intermedia (metas), con las anteriores ya escritas.
      const failOnWrite = (): void => {
        throw new Error('cuota agotada');
      };
      db.goals.hook('creating', failOnWrite);
      try {
        await expect(importBackup(backup, mode)).rejects.toThrow();
      } finally {
        db.goals.hook('creating').unsubscribe(failOnWrite);
      }
      expect(await snapshot()).toEqual(before);
    }
    expect(await db.accounts.get(keep.id)).toEqual(keep);
  });
});

describe('copia: cifrado', () => {
  it('cifra, exige contraseña, rechaza la incorrecta y restaura con la buena', async () => {
    await seedEverything();
    const original = await exportBackup();
    const { filename, content } = await createBackupFile(PASSWORD);
    expect(filename).toMatch(/\.cifrado\.json$/);
    expect(isEncryptedBackup(content)).toBe(true);
    // Nada legible dentro del archivo.
    expect(content).not.toContain('Banco');
    expect(content).not.toContain('transactions');
    const envelope = JSON.parse(content) as Record<string, unknown>;
    expect(envelope).toMatchObject({ app: BACKUP_APP_ID, encrypted: true, kdf: 'PBKDF2', hash: 'SHA-256', cipher: 'AES-GCM', iterations: PBKDF2_ITERATIONS });

    await resetDatabase();
    const before = await snapshot();
    await expectCode(parseBackup(content), 'PASSWORD_REQUIRED');
    await expectCode(parseBackup(content, ''), 'PASSWORD_REQUIRED');
    await expect(parseBackup(content, 'incorrecta-y-larga')).rejects.toMatchObject({
      code: 'WRONG_PASSWORD',
      message: expect.stringMatching(/contraseña/i),
    });
    // Archivo manipulado: mismo error, y nunca datos a medias.
    const ciphertext = String(envelope.ciphertext);
    const flipped = (ciphertext.startsWith('A') ? 'B' : 'A') + ciphertext.slice(1);
    await expectCode(parseBackup(JSON.stringify({ ...envelope, ciphertext: flipped }), PASSWORD), 'WRONG_PASSWORD');
    await expectCode(parseBackup(JSON.stringify({ ...envelope, salt: undefined }), PASSWORD), 'INVALID_BACKUP');
    await expectCode(parseBackup(JSON.stringify({ ...envelope, iterations: 10 }), PASSWORD), 'INVALID_BACKUP');
    expect(await snapshot()).toEqual(before);

    const parsed = await parseBackup(content, PASSWORD);
    expect(parsed.data).toEqual(original.data);
    await importBackup(parsed, 'replace');
    expect((await exportBackup()).data).toEqual(original.data);
  }, 120_000);

  it('cada cifrado usa sal y vector nuevos; contraseñas cortas se rechazan', async () => {
    const first = await encryptText('hola', PASSWORD);
    const second = await encryptText('hola', PASSWORD);
    expect(first.salt).not.toBe(second.salt);
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
    expect(await decryptText(first, PASSWORD)).toBe('hola');
    expect(await decryptText(await encryptText('ñ — ☕ 日本', PASSWORD), PASSWORD)).toBe('ñ — ☕ 日本');
    await expectCode(encryptText('hola', 'corta'), 'VALIDATION');
    await expectCode(serializeBackup(await exportBackup(), '1234567'), 'VALIDATION');
    await expectCode(decryptText({ ...first, iv: '' }, PASSWORD), 'INVALID_BACKUP');
  }, 120_000);

  it('un sobre cifrado que no contiene una copia válida se rechaza', async () => {
    const envelope = await encryptText('{"app":"otra"}', PASSWORD);
    await expectCode(parseBackup(JSON.stringify(envelope), PASSWORD), 'INVALID_BACKUP');
    expect(isEncryptedBackup('no json')).toBe(false);
    expect(isEncryptedBackup('{"app":"otra","encrypted":true}')).toBe(false);
  }, 120_000);
});
