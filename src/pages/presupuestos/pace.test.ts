import { dailyAllowance, expectedSpend, monthPace, movementsLink } from './pace';

describe('monthPace', () => {
  it('describe el mes en curso contando hoy', () => {
    expect(monthPace('2026-03', '2026-03-10')).toEqual({ phase: 'current', day: 10, days: 31, daysLeft: 22 });
  });

  it('marca meses pasados y futuros', () => {
    expect(monthPace('2026-02', '2026-03-10')).toEqual({ phase: 'past', day: 28, days: 28, daysLeft: 0 });
    expect(monthPace('2026-04', '2026-03-10')).toEqual({ phase: 'future', day: 0, days: 30, daysLeft: 30 });
  });
});

describe('expectedSpend', () => {
  it('reparte el presupuesto de forma uniforme entre los días', () => {
    expect(expectedSpend(30000, monthPace('2026-04', '2026-04-15'))).toBe(15000);
  });

  it('es 0 antes de empezar y el total al cerrar el mes', () => {
    expect(expectedSpend(30000, monthPace('2026-04', '2026-03-15'))).toBe(0);
    expect(expectedSpend(30000, monthPace('2026-04', '2026-05-01'))).toBe(30000);
    expect(expectedSpend(30000, monthPace('2026-04', '2026-04-30'))).toBe(30000);
  });
});

describe('dailyAllowance', () => {
  it('reparte el restante entre los días que quedan, hacia abajo', () => {
    expect(dailyAllowance(1000, monthPace('2026-04', '2026-04-28'))).toBe(333);
  });

  it('no aplica sin restante o con el mes cerrado', () => {
    expect(dailyAllowance(0, monthPace('2026-04', '2026-04-28'))).toBeNull();
    expect(dailyAllowance(1000, monthPace('2026-03', '2026-04-28'))).toBeNull();
  });
});

describe('movementsLink', () => {
  it('filtra por categoría y por el rango del mes', () => {
    expect(movementsLink('2026-02', 'abc')).toBe(
      '/movimientos?desde=2026-02-01&hasta=2026-02-28&categorias=abc&tipos=gasto',
    );
  });

  it('usa el valor «sin-categoria» para los gastos sin clasificar', () => {
    expect(movementsLink('2026-02', null)).toContain('categorias=sin-categoria');
  });
});
