import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, CATEGORY_ICONS, PALETTE } from '@/domain/constants';
import { categorySchema, settingsSchema } from '@/domain/schemas';
import { SETTINGS_ID, newId } from '@/domain/types';
import { db, resetDatabase } from './db';

describe('base de datos', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('siembra los ajustes por defecto', async () => {
    const settings = await db.settings.get(SETTINGS_ID);
    expect(settings).toMatchObject({
      id: 'app',
      baseCurrency: 'PEN',
      locale: 'es-PE',
      theme: 'system',
      exchangeRates: {},
      onboardingDone: false,
      lastBackupAt: null,
    });
    expect(settingsSchema.safeParse(settings).success).toBe(true);
    expect(await db.settings.count()).toBe(1);
  });

  it('siembra las categorías por defecto y ningún otro dato', async () => {
    const categories = await db.categories.toArray();
    expect(categories).toHaveLength(DEFAULT_CATEGORIES.length);
    expect(categories.some((c) => c.kind === 'income')).toBe(true);
    expect(categories.some((c) => c.kind === 'expense')).toBe(true);
    for (const table of [
      db.accounts,
      db.transactions,
      db.budgets,
      db.goals,
      db.goalContributions,
      db.debts,
      db.recurringRules,
    ]) {
      expect(await table.count()).toBe(0);
    }
  });

  it('las categorías por defecto son válidas, con ids y nombres únicos por tipo', () => {
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const category of DEFAULT_CATEGORIES) {
      expect(categorySchema.safeParse(category).success).toBe(true);
      expect(CATEGORY_ICONS).toContain(category.icon);
      expect(PALETTE).toContain(category.color);
      ids.add(category.id);
      names.add(`${category.kind}:${category.name.toLowerCase()}`);
    }
    expect(ids.size).toBe(DEFAULT_CATEGORIES.length);
    expect(names.size).toBe(DEFAULT_CATEGORIES.length);
  });

  it('resetDatabase borra los datos del usuario y vuelve a sembrar', async () => {
    const now = new Date().toISOString();
    await db.accounts.add({
      id: newId(),
      name: 'Cuenta de prueba',
      type: 'bank',
      currency: 'PEN',
      openingBalance: 0,
      color: '#2f6f4f',
      archived: false,
      createdAt: now,
      updatedAt: now,
    });
    await db.categories.clear();
    await db.settings.update(SETTINGS_ID, { onboardingDone: true });

    await resetDatabase();

    expect(await db.accounts.count()).toBe(0);
    expect(await db.categories.count()).toBe(DEFAULT_CATEGORIES.length);
    expect((await db.settings.get(SETTINGS_ID))?.onboardingDone).toBe(false);
  });

  it('impide dos presupuestos para la misma categoría y mes', async () => {
    await db.budgets.add({ id: newId(), categoryId: 'c1', month: '2026-03', amount: 1000 });
    await expect(
      db.budgets.add({ id: newId(), categoryId: 'c1', month: '2026-03', amount: 2000 }),
    ).rejects.toThrow();
    await db.budgets.add({ id: newId(), categoryId: 'c1', month: '2026-04', amount: 2000 });
    expect(await db.budgets.count()).toBe(2);
  });

  it('newId genera identificadores únicos con forma de UUID', () => {
    const a = newId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newId()).not.toBe(a);
  });
});
