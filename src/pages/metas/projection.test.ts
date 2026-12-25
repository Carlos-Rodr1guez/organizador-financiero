import { firstDate, projectGoal } from './projection';

const base = { targetAmount: 100_000, today: '2026-04-11' };

describe('projectGoal', () => {
  it('proyecta la fecha con el ritmo real desde el primer aporte', () => {
    // 20 000 en 100 días → 200 al día; faltan 80 000 → 400 días.
    const result = projectGoal({ ...base, saved: 20_000, firstContributionDate: '2026-01-01' });
    expect(result).toEqual({
      kind: 'projected',
      date: '2027-05-16',
      daysNeeded: 400,
      monthlyPace: 6083,
      deltaDays: null,
    });
  });

  it('compara con la fecha objetivo', () => {
    const late = projectGoal({
      ...base,
      saved: 20_000,
      firstContributionDate: '2026-01-01',
      targetDate: '2027-05-06',
    });
    expect(late).toMatchObject({ kind: 'projected', deltaDays: 10 });
    const early = projectGoal({
      ...base,
      saved: 20_000,
      firstContributionDate: '2026-01-01',
      targetDate: '2027-05-26',
    });
    expect(early).toMatchObject({ kind: 'projected', deltaDays: -10 });
  });

  it('redondea los días hacia arriba', () => {
    // 30 000 en 10 días → faltan 70 000 → 23,33 días → 24.
    const result = projectGoal({ ...base, saved: 30_000, firstContributionDate: '2026-04-01' });
    expect(result).toMatchObject({ kind: 'projected', daysNeeded: 24 });
  });

  it('no proyecta sin aportes, con poco historial o sin ahorro neto', () => {
    expect(projectGoal({ ...base, saved: 0, firstContributionDate: null })).toEqual({
      kind: 'no_pace',
      reason: 'no_contributions',
    });
    expect(projectGoal({ ...base, saved: 500, firstContributionDate: '2026-04-08' })).toEqual({
      kind: 'no_pace',
      reason: 'short_history',
    });
    expect(projectGoal({ ...base, saved: -500, firstContributionDate: '2026-01-01' })).toEqual({
      kind: 'no_pace',
      reason: 'not_saving',
    });
  });

  it('reconoce la meta completada y los ritmos inalcanzables', () => {
    expect(projectGoal({ ...base, saved: 100_000, firstContributionDate: '2026-01-01' })).toEqual({
      kind: 'completed',
    });
    expect(
      projectGoal({ targetAmount: 1_000_000_000, today: '2026-04-11', saved: 1, firstContributionDate: '2026-01-01' }),
    ).toMatchObject({ kind: 'too_far' });
  });
});

describe('firstDate', () => {
  it('devuelve la fecha más antigua', () => {
    expect(firstDate([{ date: '2026-03-02' }, { date: '2026-01-15' }, { date: '2026-02-01' }])).toBe('2026-01-15');
    expect(firstDate([])).toBeNull();
  });
});
