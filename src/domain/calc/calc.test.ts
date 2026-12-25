import { buildAmortizationPlan, fixedPayment, monthlyInterest } from './amortization';
import {
  balanceDelta,
  computeBalance,
  computeBalances,
  consolidateBalances,
} from './balances';
import { cardCycle, summarizeCreditCard } from './creditCard';
import { collectIntegrityIssues, type Dataset } from './integrity';
import { ceilDiv, computeDebtStatus, computeGoalProgress, simpleInterest } from './progress';
import {
  cashFlow,
  categoryBreakdown,
  compareBreakdowns,
  delta,
  monthlySeries,
  netWorthSeries,
  summarizePeriod,
  type LedgerContext,
} from './reports';
import { foldText, normalizeNote, normalizeTagList, sameName } from './text';
import type { Account, Category, Debt, Goal, Transaction } from '@/domain/types';

const STAMP = '2026-01-01T00:00:00.000Z';

function account(id: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    name: id,
    type: 'bank',
    currency: 'PEN',
    openingBalance: 0,
    color: '#2f6f4f',
    archived: false,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

let sequence = 0;
function tx(overrides: Partial<Transaction> & Pick<Transaction, 'type' | 'amount' | 'accountId' | 'date'>): Transaction {
  sequence += 1;
  return { id: `t${sequence}`, note: '', tags: [], createdAt: STAMP, updatedAt: STAMP, ...overrides };
}

const category = (id: string, kind: Category['kind'], name = id): Category => ({
  id,
  name,
  kind,
  color: '#3566a8',
  icon: 'tag',
  archived: false,
});

describe('texto', () => {
  it('compara sin mayúsculas ni tildes', () => {
    expect(foldText('  Alimentación ')).toBe('alimentacion');
    expect(sameName('EDUCACIÓN', 'educacion')).toBe(true);
    expect(sameName('Ocio', 'Ocios')).toBe(false);
  });

  it('normaliza etiquetas y notas', () => {
    expect(normalizeTagList([' Casa ', 'casa', '', 'VIAJE  largo'])).toEqual(['casa', 'viaje largo']);
    expect(normalizeTagList(undefined)).toEqual([]);
    expect(normalizeNote('  hola  ')).toBe('hola');
    expect(normalizeNote('x'.repeat(300))).toHaveLength(280);
    expect(normalizeNote(undefined)).toBe('');
  });
});

describe('saldos derivados', () => {
  const a = account('a', { openingBalance: 10_000 });
  const b = account('b', { openingBalance: -500 });
  const usd = account('usd', { currency: 'USD', openingBalance: 100 });
  const movements = [
    tx({ type: 'income', amount: 2_500, accountId: 'a', date: '2026-01-10' }),
    tx({ type: 'expense', amount: 1_234, accountId: 'a', date: '2026-01-15' }),
    tx({ type: 'transfer', amount: 3_000, accountId: 'a', toAccountId: 'b', date: '2026-02-01' }),
    tx({ type: 'transfer', amount: 3_750, accountId: 'a', toAccountId: 'usd', toAmount: 1_000, date: '2026-02-10' }),
    tx({ type: 'expense', amount: 1, accountId: 'b', date: '2026-03-01' }),
  ];

  it('aplica apertura + ingresos − gastos − salidas + entradas', () => {
    const balances = computeBalances([a, b, usd], movements);
    expect(balances.get('a')).toBe(10_000 + 2_500 - 1_234 - 3_000 - 3_750);
    expect(balances.get('b')).toBe(-500 + 3_000 - 1);
    expect(balances.get('usd')).toBe(100 + 1_000);
  });

  it('una transferencia entre monedas resta `amount` y suma `toAmount`', () => {
    const transfer = movements[3];
    if (!transfer) throw new Error('falta el movimiento');
    expect(balanceDelta(transfer, 'a')).toBe(-3_750);
    expect(balanceDelta(transfer, 'usd')).toBe(1_000);
    expect(balanceDelta(transfer, 'b')).toBe(0);
  });

  it('respeta la fecha de corte (inclusive) y siempre cuenta la apertura', () => {
    expect(computeBalance(a, movements, '2026-01-09')).toBe(10_000);
    expect(computeBalance(a, movements, '2026-01-10')).toBe(12_500);
    expect(computeBalance(a, movements, '2026-02-01')).toBe(12_500 - 1_234 - 3_000);
    expect(computeBalances([a], movements, '2025-12-31').get('a')).toBe(10_000);
  });

  it('coincide el cálculo por cuenta con el de una sola pasada', () => {
    const all = computeBalances([a, b, usd], movements, '2026-02-05');
    for (const item of [a, b, usd]) {
      expect(computeBalance(item, movements, '2026-02-05')).toBe(all.get(item.id));
    }
  });

  it('consolida en moneda base, separa activos y pasivos y avisa de tipos que faltan', () => {
    const rates = { baseCurrency: 'PEN', exchangeRates: { USD: '3.75' } };
    const result = consolidateBalances(
      [
        { currency: 'PEN', balance: 10_000 },
        { currency: 'PEN', balance: -2_500 },
        { currency: 'USD', balance: 1_000 },
        { currency: 'EUR', balance: 500 },
        { currency: 'GBP', balance: 0 },
      ],
      rates,
    );
    expect(result).toEqual({ assets: 13_750, liabilities: 2_500, net: 11_250, missingRates: ['EUR'] });
  });
});

describe('tarjeta de crédito', () => {
  it('calcula cierre y vencimiento en un mes normal', () => {
    expect(cardCycle(20, 5, '2026-03-10')).toEqual({
      lastClosingDate: '2026-02-20',
      nextClosingDate: '2026-03-20',
      nextDueDate: '2026-04-05',
      daysUntilClosing: 10,
      daysUntilDue: 26,
    });
  });

  it('el día de cierre de hoy es a la vez el último y el próximo', () => {
    const cycle = cardCycle(15, 15, '2026-06-15');
    expect(cycle.lastClosingDate).toBe('2026-06-15');
    expect(cycle.nextClosingDate).toBe('2026-06-15');
    expect(cycle.daysUntilClosing).toBe(0);
    expect(cycle.daysUntilDue).toBe(0);
  });

  it.each([
    [31, '2026-02-10', '2026-01-31', '2026-02-28'],
    [31, '2028-02-10', '2028-01-31', '2028-02-29'],
    [30, '2026-02-28', '2026-02-28', '2026-02-28'],
    [29, '2026-03-01', '2026-02-28', '2026-03-29'],
    [29, '2028-02-29', '2028-02-29', '2028-02-29'],
    [31, '2026-04-30', '2026-04-30', '2026-04-30'],
    [31, '2026-05-01', '2026-04-30', '2026-05-31'],
    [31, '2026-12-31', '2026-12-31', '2026-12-31'],
    [1, '2026-12-31', '2026-12-01', '2027-01-01'],
  ])('día %i visto el %s → último cierre %s, próximo %s', (day, today, last, next) => {
    const cycle = cardCycle(day, undefined, today);
    expect(cycle.lastClosingDate).toBe(last);
    expect(cycle.nextClosingDate).toBe(next);
    expect(cycle.nextDueDate).toBeNull();
    expect(cycle.daysUntilDue).toBeNull();
  });

  it('sin día de cierre no hay fechas ni deuda facturada', () => {
    const card = account('card', { type: 'credit_card' });
    const summary = summarizeCreditCard(card, [], '2026-03-10');
    expect(summary.nextClosingDate).toBeNull();
    expect(summary.statementBalance).toBeNull();
    expect(summary.creditLimit).toBeNull();
    expect(summary.availableCredit).toBeNull();
    expect(summary.utilizationPct).toBeNull();
  });

  it('resume deuda, disponible, uso y deuda facturada pendiente', () => {
    const card = account('card', {
      type: 'credit_card',
      openingBalance: -10_000,
      creditLimit: 100_000,
      closingDay: 20,
      dueDay: 5,
    });
    const movements = [
      tx({ type: 'expense', amount: 25_000, accountId: 'card', date: '2026-02-10' }),
      // Cierre 20 feb: deuda facturada 35 000.
      tx({ type: 'expense', amount: 5_000, accountId: 'card', date: '2026-02-25' }),
      tx({ type: 'transfer', amount: 20_000, accountId: 'bank', toAccountId: 'card', date: '2026-03-01' }),
      // Pago futuro: cuenta en el saldo total pero no como pago ya hecho.
      tx({ type: 'transfer', amount: 1_000, accountId: 'bank', toAccountId: 'card', date: '2026-03-15' }),
    ];
    const summary = summarizeCreditCard(card, movements, '2026-03-10');
    expect(summary.balance).toBe(-10_000 - 25_000 - 5_000 + 20_000 + 1_000);
    expect(summary.debt).toBe(19_000);
    expect(summary.availableCredit).toBe(81_000);
    expect(summary.utilizationPct).toBe(19);
    expect(summary.statementBalance).toBe(35_000 - 20_000);
    expect(summary.nextClosingDate).toBe('2026-03-20');
    expect(summary.nextDueDate).toBe('2026-04-05');
  });

  it('saldo a favor: sin deuda, y la deuda facturada nunca es negativa', () => {
    const card = account('card', { type: 'credit_card', creditLimit: 50_000, closingDay: 31 });
    const movements = [
      tx({ type: 'expense', amount: 1_000, accountId: 'card', date: '2026-01-15' }),
      tx({ type: 'transfer', amount: 5_000, accountId: 'bank', toAccountId: 'card', date: '2026-02-02' }),
    ];
    const summary = summarizeCreditCard(card, movements, '2026-02-10');
    expect(summary.balance).toBe(4_000);
    expect(summary.debt).toBe(0);
    expect(summary.statementBalance).toBe(0);
    expect(summary.availableCredit).toBe(50_000);
    expect(summary.utilizationPct).toBe(0);
  });

  it('puede exceder la línea de crédito', () => {
    const card = account('card', { type: 'credit_card', creditLimit: 1_000, openingBalance: -1_500 });
    const summary = summarizeCreditCard(card, [], '2026-02-10');
    expect(summary.availableCredit).toBe(-500);
    expect(summary.utilizationPct).toBe(150);
  });
});

describe('amortización', () => {
  it('interés mensual con redondeo bancario', () => {
    expect(monthlyInterest(100_000, 12)).toBe(1_000);
    expect(monthlyInterest(50, 12)).toBe(0); // 0,5 → par
    expect(monthlyInterest(150, 12)).toBe(2); // 1,5 → par
    expect(monthlyInterest(250, 12)).toBe(2); // 2,5 → par
    expect(monthlyInterest(100_000, 0)).toBe(0);
  });

  it('sin interés reparte el capital y la última cuota cuadra al céntimo', () => {
    const plan = buildAmortizationPlan({
      principal: 100,
      annualRatePct: 0,
      startDate: '2026-01-31',
      plan: { months: 3 },
    });
    expect(plan.rows.map((row) => row.payment)).toEqual([34, 34, 32]);
    expect(plan.rows.map((row) => row.date)).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
    expect(plan.totalInterest).toBe(0);
    expect(plan.totalPaid).toBe(100);
    expect(plan.payoffDate).toBe('2026-04-30');
    expect(plan.monthlyPayment).toBe(34);
  });

  it.each([
    [1_000_000, 12, 12],
    [1_000_000, 12.5, 36],
    [123_457, 29.99, 7],
    [5_000_000, 8.75, 240],
    [99, 45, 5],
    [1, 10, 1],
    [1_000_000_00, 0.01, 600],
  ])('capital %i al %f %% en %i cuotas: cuadra exactamente', (principal, rate, months) => {
    const plan = buildAmortizationPlan({
      principal,
      annualRatePct: rate,
      startDate: '2026-01-15',
      plan: { months },
    });
    expect(plan.rows.length).toBeLessThanOrEqual(months);
    let balance = principal;
    for (const row of plan.rows) {
      expect(Number.isInteger(row.payment)).toBe(true);
      expect(row.interest).toBe(monthlyInterest(balance, rate));
      expect(row.payment).toBe(row.interest + row.principal);
      expect(row.principal).toBeGreaterThanOrEqual(0);
      balance -= row.principal;
      expect(row.balance).toBe(balance);
    }
    expect(balance).toBe(0);
    expect(plan.rows.reduce((sum, row) => sum + row.principal, 0)).toBe(principal);
    expect(plan.totalPaid).toBe(principal + plan.totalInterest);
    expect(plan.totalInterest).toBe(plan.rows.reduce((sum, row) => sum + row.interest, 0));
    // Todas las cuotas salvo la última son la cuota fija.
    for (const row of plan.rows.slice(0, -1)) expect(row.payment).toBe(plan.monthlyPayment);
    expect(plan.rows.at(-1)?.payment).toBeLessThanOrEqual(plan.monthlyPayment + 1);
  });

  it('coincide con la cuota conocida de un préstamo de referencia', () => {
    // 10 000,00 al 12 % en 12 meses → cuota 888,49.
    expect(fixedPayment(1_000_000, 12, 12)).toBe(88_849);
  });

  it('con cuota fija calcula el número de cuotas', () => {
    const plan = buildAmortizationPlan({
      principal: 100_000,
      annualRatePct: 24,
      startDate: '2026-03-10',
      plan: { monthlyPayment: 30_000 },
    });
    expect(plan.rows).toHaveLength(4);
    expect(plan.rows[0]).toMatchObject({ number: 1, date: '2026-04-10', interest: 2_000, principal: 28_000 });
    expect(plan.rows.at(-1)?.balance).toBe(0);
    expect(plan.rows.at(-1)?.payment).toBeLessThan(30_000);
    expect(plan.totalPaid).toBe(100_000 + plan.totalInterest);
  });

  it('una cuota mayor que la deuda la salda en un pago', () => {
    const plan = buildAmortizationPlan({
      principal: 5_000,
      annualRatePct: 12,
      startDate: '2026-01-01',
      plan: { monthlyPayment: 999_999 },
    });
    expect(plan.rows).toEqual([
      { number: 1, date: '2026-02-01', payment: 5_050, interest: 50, principal: 5_000, balance: 0 },
    ]);
  });

  it.each([
    [{ principal: 0, annualRatePct: 10, plan: { months: 12 } }],
    [{ principal: -5, annualRatePct: 10, plan: { months: 12 } }],
    [{ principal: 10.5, annualRatePct: 10, plan: { months: 12 } }],
    [{ principal: 1_000, annualRatePct: -1, plan: { months: 12 } }],
    [{ principal: 1_000, annualRatePct: Number.NaN, plan: { months: 12 } }],
    [{ principal: 1_000, annualRatePct: 10, plan: { months: 0 } }],
    [{ principal: 1_000, annualRatePct: 10, plan: { months: 601 } }],
    [{ principal: 1_000, annualRatePct: 10, plan: { months: 2.5 } }],
    [{ principal: 1_000, annualRatePct: 10, plan: { monthlyPayment: 0 } }],
    // Interés del primer mes = 1 000: una cuota de 1 000 no amortiza nada.
    [{ principal: 100_000, annualRatePct: 12, plan: { monthlyPayment: 1_000 } }],
    // Amortiza, pero tardaría más de 600 cuotas.
    [{ principal: 100_000_000, annualRatePct: 0, plan: { monthlyPayment: 1 } }],
  ])('rechaza %j', (input) => {
    expect(() => buildAmortizationPlan({ startDate: '2026-01-01', ...input })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION' }),
    );
  });

  it('rechaza una fecha de inicio inválida', () => {
    expect(() =>
      buildAmortizationPlan({ principal: 1, annualRatePct: 0, startDate: '2026-02-30', plan: { months: 1 } }),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION' }));
  });
});

describe('progreso de metas', () => {
  const goal: Goal = {
    id: 'g',
    name: 'Viaje',
    targetAmount: 100_000,
    currency: 'PEN',
    targetDate: '2026-12-31',
    color: '#2f6f4f',
    archived: false,
    createdAt: STAMP,
  };

  it('redondea hacia arriba la división', () => {
    expect(ceilDiv(100, 3)).toBe(34);
    expect(ceilDiv(99, 3)).toBe(33);
    expect(ceilDiv(1, 12)).toBe(1);
    expect(ceilDiv(0, 5)).toBe(0);
  });

  it('calcula ahorrado, restante y aporte mensual necesario', () => {
    const progress = computeGoalProgress(goal, [{ amount: 30_000 }, { amount: -5_000 }], '2026-03-31', 1_234);
    expect(progress).toMatchObject({
      saved: 25_000,
      remaining: 75_000,
      pct: 25,
      completed: false,
      contributionsCount: 2,
      daysLeft: 275,
      overdue: false,
      linkedAccountBalance: 1_234,
      currency: 'PEN',
    });
    // 31 mar → 31 dic = 9 meses completos; 75 000 ÷ 9 = 8 333,33… → 8 334.
    expect(progress.requiredMonthly).toBe(8_334);
  });

  it('con menos de un mes por delante pide todo lo que falta', () => {
    const progress = computeGoalProgress(goal, [], '2026-12-15');
    expect(progress.requiredMonthly).toBe(100_000);
    expect(computeGoalProgress(goal, [], '2026-12-31').requiredMonthly).toBe(100_000);
    expect(computeGoalProgress(goal, [], '2026-12-31').overdue).toBe(false);
  });

  it('meta completada: 100 %, nada pendiente', () => {
    const progress = computeGoalProgress(goal, [{ amount: 120_000 }], '2027-06-01');
    expect(progress).toMatchObject({ completed: true, pct: 100, remaining: 0, requiredMonthly: 0, overdue: false });
  });

  it('meta vencida sin completar', () => {
    const progress = computeGoalProgress(goal, [{ amount: 10 }], '2027-01-01');
    expect(progress).toMatchObject({ overdue: true, requiredMonthly: null, daysLeft: -1 });
  });

  it('sin fecha objetivo, y con más retiros que aportes', () => {
    const open: Goal = { ...goal };
    delete open.targetDate;
    const progress = computeGoalProgress(open, [{ amount: 100 }, { amount: -300 }], '2026-01-01');
    expect(progress).toMatchObject({
      saved: -200,
      remaining: 100_200,
      pct: 0,
      daysLeft: null,
      requiredMonthly: null,
      overdue: false,
      linkedAccountBalance: null,
    });
  });
});

describe('estado de deudas', () => {
  const debt: Debt = {
    id: 'd',
    name: 'Préstamo',
    direction: 'i_owe',
    counterparty: 'Banco',
    principal: 100_000,
    currency: 'PEN',
    annualRatePct: 10,
    startDate: '2026-01-01',
    dueDate: '2026-06-30',
    note: '',
    closed: false,
    createdAt: STAMP,
  };

  it('interés simple base 365 con redondeo bancario', () => {
    expect(simpleInterest(100_000, 10, 365)).toBe(10_000);
    expect(simpleInterest(100_000, 10, 73)).toBe(2_000);
    expect(simpleInterest(3_650, 1, 5)).toBe(0); // 0,5 → par
    expect(simpleInterest(3_650, 1, 15)).toBe(2); // 1,5 → par
    expect(simpleInterest(100_000, 0, 100)).toBe(0);
    expect(simpleInterest(100_000, 10, -3)).toBe(0);
  });

  it('pendiente, porcentaje, último pago e interés desde el último pago', () => {
    const status = computeDebtStatus(
      debt,
      [
        { amount: 20_000, date: '2026-02-01' },
        { amount: 30_000, date: '2026-03-15' },
        { amount: 10_000, date: '2026-01-20' },
      ],
      '2026-05-27',
    );
    expect(status).toMatchObject({
      paid: 60_000,
      outstanding: 40_000,
      pct: 60,
      paymentsCount: 3,
      lastPaymentDate: '2026-03-15',
      daysUntilDue: 34,
      overdue: false,
    });
    // 40 000 × 10 % × 73 días ÷ 365 = 800.
    expect(status.estimatedInterest).toBe(800);
  });

  it('sin pagos el interés corre desde el inicio; vencida si pasa la fecha', () => {
    const status = computeDebtStatus(debt, [], '2026-07-01');
    expect(status.lastPaymentDate).toBeNull();
    expect(status.outstanding).toBe(100_000);
    expect(status.overdue).toBe(true);
    expect(status.daysUntilDue).toBe(-1);
    expect(status.estimatedInterest).toBe(simpleInterest(100_000, 10, 181));
  });

  it('pagar de más no deja pendiente negativo; cerrada o saldada no está vencida', () => {
    const paid = computeDebtStatus(debt, [{ amount: 150_000, date: '2026-02-01' }], '2026-12-01');
    expect(paid).toMatchObject({ outstanding: 0, pct: 100, overdue: false, estimatedInterest: 0 });
    const closed = computeDebtStatus({ ...debt, closed: true }, [], '2026-12-01');
    expect(closed.overdue).toBe(false);
  });
});

describe('informes', () => {
  const accounts = new Map(
    [
      account('pen'),
      account('pen2'),
      account('usd', { currency: 'USD' }),
      account('eur', { currency: 'EUR' }),
    ].map((item) => [item.id, item]),
  );
  const context: LedgerContext = {
    accounts,
    rates: { baseCurrency: 'PEN', exchangeRates: { USD: '3.75' } },
  };
  const categories = new Map(
    [category('food', 'expense', 'Comida'), category('rent', 'expense', 'Alquiler'), category('pay', 'income', 'Sueldo')].map(
      (item) => [item.id, item],
    ),
  );
  const movements = [
    tx({ type: 'income', amount: 500_000, accountId: 'pen', categoryId: 'pay', date: '2026-01-05' }),
    tx({ type: 'expense', amount: 120_000, accountId: 'pen', categoryId: 'rent', date: '2026-01-06' }),
    tx({ type: 'expense', amount: 30_000, accountId: 'pen2', categoryId: 'food', date: '2026-01-20' }),
    tx({ type: 'expense', amount: 1_000, accountId: 'usd', categoryId: 'food', date: '2026-02-03' }),
    tx({ type: 'expense', amount: 999, accountId: 'pen', date: '2026-02-10' }),
    tx({ type: 'expense', amount: 7_777, accountId: 'eur', categoryId: 'food', date: '2026-02-11' }),
    tx({ type: 'transfer', amount: 50_000, accountId: 'pen', toAccountId: 'pen2', date: '2026-02-15' }),
    tx({ type: 'transfer', amount: 37_500, accountId: 'pen', toAccountId: 'usd', toAmount: 10_000, date: '2026-03-01' }),
    tx({ type: 'income', amount: 100, accountId: 'pen', date: '2026-03-31' }),
  ];
  const q1 = { from: '2026-01-01', to: '2026-03-31' };

  it('resume el periodo sin contar transferencias y excluyendo monedas sin tipo', () => {
    const summary = summarizePeriod(movements, q1, {}, context);
    expect(summary.income).toBe(500_100);
    expect(summary.expense).toBe(120_000 + 30_000 + 3_750 + 999);
    expect(summary.net).toBe(summary.income - summary.expense);
    expect(summary.transactionCount).toBe(6);
    expect(summary.missingRates).toEqual(['EUR']);
    expect(summary.savingsRatePct).toBe(69.06);
    // 154 749 ÷ 90 días = 1 719,43… → 1 719.
    expect(summary.averageDailyExpense).toBe(1_719);
  });

  it('sin ingresos no hay tasa de ahorro; el rango es inclusivo', () => {
    const summary = summarizePeriod(movements, { from: '2026-01-06', to: '2026-01-06' }, {}, context);
    expect(summary).toMatchObject({ income: 0, expense: 120_000, savingsRatePct: null, transactionCount: 1 });
    expect(summarizePeriod(movements, { from: '2026-01-07', to: '2026-01-19' }, {}, context).transactionCount).toBe(0);
  });

  it('filtra por cuentas y por categorías (con «sin categoría»)', () => {
    expect(summarizePeriod(movements, q1, { accountIds: ['pen2', 'usd'] }, context).expense).toBe(33_750);
    expect(summarizePeriod(movements, q1, { categoryIds: ['food'] }, context)).toMatchObject({
      income: 0,
      expense: 33_750,
    });
    expect(summarizePeriod(movements, q1, { uncategorized: true }, context)).toMatchObject({
      income: 100,
      expense: 999,
    });
    expect(summarizePeriod(movements, q1, { categoryIds: ['rent'], uncategorized: true }, context).expense).toBe(120_999);
  });

  it('serie mensual con todos los meses del rango, también los vacíos', () => {
    const series = monthlySeries(movements, { from: '2025-12-15', to: '2026-04-02' }, {}, context);
    expect(series.points).toEqual([
      { month: '2025-12', income: 0, expense: 0, net: 0 },
      { month: '2026-01', income: 500_000, expense: 150_000, net: 350_000 },
      { month: '2026-02', income: 0, expense: 4_749, net: -4_749 },
      { month: '2026-03', income: 100, expense: 0, net: 100 },
      { month: '2026-04', income: 0, expense: 0, net: 0 },
    ]);
    expect(series.missingRates).toEqual(['EUR']);
  });

  it('desglose por categoría ordenado, con porcentajes que suman 100', () => {
    const breakdown = categoryBreakdown(movements, q1, {}, 'expense', context, categories);
    expect(breakdown.total).toBe(154_749);
    expect(breakdown.slices.map((slice) => [slice.categoryId, slice.amount, slice.transactionCount])).toEqual([
      ['rent', 120_000, 1],
      ['food', 33_750, 2],
      [null, 999, 1],
    ]);
    expect(breakdown.slices[2]).toMatchObject({ name: 'Sin categoría', icon: 'tag' });
    const pctSum = breakdown.slices.reduce((sum, slice) => sum + slice.pct, 0);
    expect(pctSum).toBeCloseTo(100, 1);
    const income = categoryBreakdown(movements, q1, {}, 'income', context, categories);
    expect(income.slices.map((slice) => slice.amount)).toEqual([500_000, 100]);
  });

  it('una categoría que ya no existe cuenta como «sin categoría»', () => {
    const orphan = [tx({ type: 'expense', amount: 500, accountId: 'pen', categoryId: 'ghost', date: '2026-01-02' })];
    const breakdown = categoryBreakdown(orphan, q1, {}, 'expense', context, categories);
    expect(breakdown.slices).toEqual([expect.objectContaining({ categoryId: null, amount: 500, pct: 100 })]);
  });

  it('flujo de caja: sin filtro de cuentas las transferencias no cuentan', () => {
    const flow = cashFlow(movements, q1, {}, 'month', context);
    expect(flow.points.map((point) => [point.from, point.to, point.inflow, point.outflow, point.net, point.cumulative])).toEqual([
      ['2026-01-01', '2026-01-31', 500_000, 150_000, 350_000, 350_000],
      ['2026-02-01', '2026-02-28', 0, 4_749, -4_749, 345_251],
      ['2026-03-01', '2026-03-31', 100, 0, 100, 345_351],
    ]);
    expect(flow.totalInflow).toBe(500_100);
    expect(flow.totalOutflow).toBe(154_749);
  });

  it('flujo de caja: con filtro de cuentas cuentan las transferencias que cruzan la frontera', () => {
    const inside = cashFlow(movements, q1, { accountIds: ['pen2', 'usd'] }, 'month', context);
    // Entra 500,00 a pen2 (feb) y 100,00 USD = 375,00 PEN a usd (mar).
    expect(inside.points.map((point) => [point.inflow, point.outflow])).toEqual([
      [0, 30_000],
      [50_000, 3_750],
      [37_500, 0],
    ]);
    const source = cashFlow(movements, q1, { accountIds: ['pen'] }, 'month', context);
    expect(source.points.map((point) => point.outflow)).toEqual([120_000, 999 + 50_000, 37_500]);
    // Transferencia interna al filtro: no es entrada ni salida.
    const both = cashFlow(movements, q1, { accountIds: ['pen', 'pen2'] }, 'month', context);
    expect(both.points[1]).toMatchObject({ inflow: 0, outflow: 999 });
    // Con filtro de categorías las transferencias se ignoran.
    const byCategory = cashFlow(movements, q1, { accountIds: ['pen2'], categoryIds: ['food'] }, 'month', context);
    expect(byCategory.totalInflow).toBe(0);
    expect(byCategory.totalOutflow).toBe(30_000);
  });

  it('flujo de caja por semana y por día recorta los extremos', () => {
    const weekly = cashFlow(movements, { from: '2026-01-01', to: '2026-01-11' }, {}, 'week', context);
    expect(weekly.points.map((point) => [point.from, point.to])).toEqual([
      ['2026-01-01', '2026-01-04'],
      ['2026-01-05', '2026-01-11'],
    ]);
    expect(weekly.points[1]).toMatchObject({ inflow: 500_000, outflow: 120_000 });
    const daily = cashFlow(movements, { from: '2026-01-05', to: '2026-01-06' }, {}, 'day', context);
    expect(daily.points.map((point) => point.net)).toEqual([500_000, -120_000]);
    expect(daily.points[1]?.cumulative).toBe(380_000);
  });

  it('patrimonio: saldo al final de cada intervalo, contando lo anterior al rango', () => {
    const list = [
      account('pen', { openingBalance: 1_000 }),
      account('pen2', { openingBalance: -200_000 }),
      account('usd', { currency: 'USD' }),
      account('eur', { currency: 'EUR', openingBalance: 5 }),
    ];
    const series = netWorthSeries(movements, list, { from: '2026-02-01', to: '2026-03-31' }, 'month', context.rates);
    // Fin de febrero: pen = 1 000 + 500 000 − 120 000 − 999 − 50 000 = 330 001;
    // pen2 = −200 000 − 30 000 + 50 000 = −180 000; usd = −1 000 USD = −3 750 PEN.
    expect(series.points[0]).toEqual({ date: '2026-02-28', assets: 330_001, liabilities: 183_750, net: 146_251 });
    // Fin de marzo: pen = 330 001 − 37 500 + 100 = 292 601; usd = 9 000 USD = 33 750 PEN.
    expect(series.points[1]).toEqual({ date: '2026-03-31', assets: 326_351, liabilities: 180_000, net: 146_351 });
    expect(series.missingRates).toEqual(['EUR']);
  });

  it('patrimonio de un subconjunto de cuentas ignora el resto', () => {
    const series = netWorthSeries(movements, [account('pen2')], { from: '2026-01-01', to: '2026-02-28' }, 'month', context.rates);
    expect(series.points.map((point) => point.net)).toEqual([-30_000, 20_000]);
    expect(series.missingRates).toEqual([]);
  });

  it('variaciones entre periodos', () => {
    expect(delta(150, 100)).toEqual({ absolute: 50, pct: 50 });
    expect(delta(50, 100)).toEqual({ absolute: -50, pct: -50 });
    expect(delta(100, 0)).toEqual({ absolute: 100, pct: null });
    expect(delta(0, -200)).toEqual({ absolute: 200, pct: 100 });
    const january = categoryBreakdown(movements, { from: '2026-01-01', to: '2026-01-31' }, {}, 'expense', context, categories);
    const february = categoryBreakdown(movements, { from: '2026-02-01', to: '2026-02-28' }, {}, 'expense', context, categories);
    const rows = compareBreakdowns(february.slices, january.slices);
    expect(rows.map((row) => [row.categoryId, row.current, row.previous, row.delta.absolute])).toEqual([
      ['rent', 0, 120_000, -120_000],
      ['food', 3_750, 30_000, -26_250],
      [null, 999, 0, 999],
    ]);
    expect(rows[2]?.delta.pct).toBeNull();
  });
});

describe('integridad referencial', () => {
  const base = (): { -readonly [K in keyof Dataset]: Dataset[K][number][] } => ({
    accounts: [account('a'), account('b'), account('u', { currency: 'USD' })],
    categories: [category('food', 'expense'), category('pay', 'income')],
    transactions: [
      tx({ id: 'x1', type: 'expense', amount: 10, accountId: 'a', categoryId: 'food', date: '2026-01-01' }),
      tx({ id: 'x2', type: 'transfer', amount: 10, accountId: 'a', toAccountId: 'b', date: '2026-01-01' }),
      tx({ id: 'x3', type: 'transfer', amount: 10, accountId: 'a', toAccountId: 'u', toAmount: 3, date: '2026-01-01' }),
    ],
    budgets: [{ id: 'b1', categoryId: 'food', month: '2026-01', amount: 100 }],
    goals: [],
    goalContributions: [],
    debts: [],
    recurringRules: [],
  });

  it('un conjunto coherente no tiene problemas', () => {
    expect(collectIntegrityIssues(base())).toEqual([]);
  });

  it('detecta cada tipo de referencia rota', () => {
    const cases: Array<[string, (data: ReturnType<typeof base>) => void]> = [
      ['cuenta', (d) => d.transactions.push(tx({ type: 'income', amount: 1, accountId: 'zzz', date: '2026-01-01' }))],
      ['destino', (d) => d.transactions.push(tx({ type: 'transfer', amount: 1, accountId: 'a', toAccountId: 'zzz', date: '2026-01-01' }))],
      ['sin destino', (d) => d.transactions.push(tx({ type: 'transfer', amount: 1, accountId: 'a', date: '2026-01-01' }))],
      ['misma cuenta', (d) => d.transactions.push(tx({ type: 'transfer', amount: 1, accountId: 'a', toAccountId: 'a', date: '2026-01-01' }))],
      ['falta toAmount', (d) => d.transactions.push(tx({ type: 'transfer', amount: 1, accountId: 'a', toAccountId: 'u', date: '2026-01-01' }))],
      ['sobra toAmount', (d) => d.transactions.push(tx({ type: 'transfer', amount: 1, accountId: 'a', toAccountId: 'b', toAmount: 1, date: '2026-01-01' }))],
      ['categoría', (d) => d.transactions.push(tx({ type: 'expense', amount: 1, accountId: 'a', categoryId: 'zzz', date: '2026-01-01' }))],
      ['tipo de categoría', (d) => d.transactions.push(tx({ type: 'income', amount: 1, accountId: 'a', categoryId: 'food', date: '2026-01-01' }))],
      ['transferencia con categoría', (d) => d.transactions.push(tx({ type: 'transfer', amount: 1, accountId: 'a', toAccountId: 'b', categoryId: 'food', date: '2026-01-01' }))],
      ['gasto con destino', (d) => d.transactions.push(tx({ type: 'expense', amount: 1, accountId: 'a', toAccountId: 'b', date: '2026-01-01' }))],
      ['deuda', (d) => d.transactions.push(tx({ type: 'expense', amount: 1, accountId: 'a', debtId: 'zzz', date: '2026-01-01' }))],
      ['meta', (d) => d.transactions.push(tx({ type: 'expense', amount: 1, accountId: 'a', goalId: 'zzz', date: '2026-01-01' }))],
      ['regla', (d) => d.transactions.push(tx({ type: 'expense', amount: 1, accountId: 'a', recurringId: 'zzz', date: '2026-01-01' }))],
      ['id repetido', (d) => d.accounts.push(account('a'))],
      ['presupuesto sin categoría', (d) => d.budgets.push({ id: 'b2', categoryId: 'zzz', month: '2026-01', amount: 1 })],
      ['presupuesto de ingreso', (d) => d.budgets.push({ id: 'b2', categoryId: 'pay', month: '2026-01', amount: 1 })],
      ['presupuesto duplicado', (d) => d.budgets.push({ id: 'b2', categoryId: 'food', month: '2026-01', amount: 1 })],
      ['meta sin cuenta', (d) => d.goals.push({ id: 'g', name: 'g', targetAmount: 1, currency: 'PEN', accountId: 'zzz', color: '#000000', archived: false, createdAt: STAMP })],
      ['meta en otra moneda', (d) => d.goals.push({ id: 'g', name: 'g', targetAmount: 1, currency: 'PEN', accountId: 'u', color: '#000000', archived: false, createdAt: STAMP })],
      ['aporte sin meta', (d) => d.goalContributions.push({ id: 'c', goalId: 'zzz', date: '2026-01-01', amount: 1, note: '' })],
      [
        'aporte sin movimiento',
        (d) => {
          d.goals.push({ id: 'g', name: 'g', targetAmount: 1, currency: 'PEN', color: '#000000', archived: false, createdAt: STAMP });
          d.goalContributions.push({ id: 'c', goalId: 'g', date: '2026-01-01', amount: 1, note: '', transactionId: 'zzz' });
        },
      ],
      [
        'plantilla recurrente',
        (d) =>
          d.recurringRules.push({
            id: 'r',
            template: { type: 'expense', amount: 1, accountId: 'zzz', note: '', tags: [] },
            frequency: 'monthly',
            interval: 1,
            startDate: '2026-01-01',
            nextDate: '2026-01-01',
            active: true,
            createdAt: STAMP,
          }),
      ],
    ];
    for (const [label, corrupt] of cases) {
      const data = base();
      corrupt(data);
      expect(collectIntegrityIssues(data).length, label).toBeGreaterThan(0);
    }
  });
});
