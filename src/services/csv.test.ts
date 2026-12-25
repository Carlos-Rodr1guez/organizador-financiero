import { db, resetDatabase } from '@/db/db';
import { DEFAULT_CATEGORIES } from '@/domain/constants';
import { archiveAccount, getAccountBalance } from './accounts';
import {
  CSV_EXPORT_COLUMNS,
  escapeCsvCell,
  unprotectCsvText,
  exportTransactionsCsv,
  importCsv,
  parseCsv,
  parseCsvDate,
  previewCsvImport,
  suggestCsvMapping,
  type CsvMapping,
} from './csv';
import { expectCode, FOOD, makeAccount, SALARY, snapshot } from './testkit';
import { createTransaction, createTransfer, listTransactions } from './transactions';

beforeEach(() => resetDatabase());

const BOM = String.fromCharCode(0xfeff);

function parseError(text: string): unknown {
  try {
    parseCsv(text);
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('csv: análisis', () => {
  it('lee comillas, comillas escapadas, separadores y saltos de línea dentro de celdas', () => {
    const parsed = parseCsv('Fecha,Nota,Importe\r\n2026-01-05,"Cena, con ""amigos""",-45.50\r\n2026-01-06,"Línea 1\nLínea 2",10\r\n');
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(['Fecha', 'Nota', 'Importe']);
    expect(parsed.rows).toEqual([
      ['2026-01-05', 'Cena, con "amigos"', '-45.50'],
      ['2026-01-06', 'Línea 1\nLínea 2', '10'],
    ]);
  });

  it('detecta punto y coma y tabulador, y quita el BOM', () => {
    const semicolon = parseCsv(`${BOM}Fecha;Importe;Nota\n05/01/2026;1.234,56;"a;b"\n`);
    expect(semicolon.delimiter).toBe(';');
    expect(semicolon.headers).toEqual(['Fecha', 'Importe', 'Nota']);
    expect(semicolon.rows).toEqual([['05/01/2026', '1.234,56', 'a;b']]);
    const tab = parseCsv('Fecha\tImporte\n2026-01-05\t10,5\n');
    expect(tab.delimiter).toBe('\t');
    expect(tab.rows).toEqual([['2026-01-05', '10,5']]);
    // Las comas dentro de comillas de la cabecera no cuentan para detectar.
    expect(parseCsv('"a,b,c,d";x\n1;2\n').delimiter).toBe(';');
    // Delimitador forzado.
    expect(parseCsv('a;b\n1;2\n', ',').headers).toEqual(['a;b']);
  });

  it('ignora líneas vacías, rellena filas cortas y nombra columnas sobrantes', () => {
    const parsed = parseCsv('Fecha,Importe\n\n2026-01-05\n,,\n2026-01-06,5,extra\n   \n');
    expect(parsed.headers).toEqual(['Fecha', 'Importe', 'Columna 3']);
    expect(parsed.rows).toEqual([
      ['2026-01-05', '', ''],
      ['2026-01-06', '5', 'extra'],
    ]);
    expect(parseCsv('a,,c\n1,2,3').headers).toEqual(['a', 'Columna 2', 'c']);
    // Sin salto de línea final y con espacios alrededor.
    expect(parseCsv(' a , b \n 1 , " 2 " ').rows).toEqual([['1', ' 2 ']]);
  });

  it('rechaza archivos vacíos, sin datos o con comillas sin cerrar', () => {
    for (const text of ['', '   \n  ', BOM, 'Fecha,Importe\n', 'Fecha,Importe\n,\n', 'Fecha,Nota\n2026-01-01,"sin cerrar\n']) {
      expect(parseError(text)).toMatchObject({ name: 'DomainError', code: 'CSV_PARSE' });
    }
    expect(parseError(42 as unknown as string)).toMatchObject({ code: 'CSV_PARSE' });
  });

  it('interpreta fechas en cada formato y rechaza las imposibles', () => {
    expect(parseCsvDate('2026-03-05', 'yyyy-MM-dd')).toBe('2026-03-05');
    expect(parseCsvDate('05/03/2026', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(parseCsvDate('5/3/2026', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(parseCsvDate('03/05/2026', 'MM/dd/yyyy')).toBe('2026-03-05');
    expect(parseCsvDate('05-03-2026', 'dd-MM-yyyy')).toBe('2026-03-05');
    expect(parseCsvDate('05.03.2026', 'dd.MM.yyyy')).toBe('2026-03-05');
    expect(parseCsvDate('05/03/2026 14:30', 'dd/MM/yyyy')).toBe('2026-03-05');
    expect(parseCsvDate('29/02/2028', 'dd/MM/yyyy')).toBe('2028-02-29');
    expect(parseCsvDate('29/02/2026', 'dd/MM/yyyy')).toBeNull();
    expect(parseCsvDate('31/04/2026', 'dd/MM/yyyy')).toBeNull();
    expect(parseCsvDate('13/13/2026', 'dd/MM/yyyy')).toBeNull();
    expect(parseCsvDate('2026-03-05', 'dd/MM/yyyy')).toBeNull();
    expect(parseCsvDate('', 'yyyy-MM-dd')).toBeNull();
    expect(parseCsvDate('ayer', 'yyyy-MM-dd')).toBeNull();
  });

  it('sugiere el mapeo a partir de cabeceras y muestras', () => {
    expect(suggestCsvMapping(parseCsv('Fecha;Descripción;Monto;Categoría;Etiquetas\n15/01/2026;x;-5;Comida;a'))).toEqual({
      dateColumn: 0,
      dateFormat: 'dd/MM/yyyy',
      amount: { mode: 'signed', column: 2 },
      noteColumn: 1,
      categoryColumn: 3,
      tagsColumn: 4,
    });
    expect(suggestCsvMapping(parseCsv('Date,Cargo,Abono,Concepto\n2026-01-15,5,,x'))).toEqual({
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'split', incomeColumn: 2, expenseColumn: 1 },
      noteColumn: 3,
    });
    expect(suggestCsvMapping(parseCsv('Fecha,Tipo,Importe\n01/15/2026,Gasto,5'))).toEqual({
      dateColumn: 0,
      dateFormat: 'MM/dd/yyyy',
      amount: { mode: 'typed', column: 2, typeColumn: 1 },
    });
    expect(suggestCsvMapping(parseCsv('a,b\n1,2'))).toEqual({});
  });
});

describe('csv: exportación', () => {
  it('neutraliza fórmulas y entrecomilla lo necesario', () => {
    expect(escapeCsvCell('=SUMA(A1:A9)')).toBe("'=SUMA(A1:A9)");
    expect(escapeCsvCell('+51 999')).toBe("'+51 999");
    expect(escapeCsvCell('-10')).toBe("'-10");
    expect(escapeCsvCell('@cmd')).toBe("'@cmd");
    expect(escapeCsvCell('\tx')).toBe("'\tx");
    expect(escapeCsvCell('=1,2')).toBe('"\'=1,2"');
    expect(escapeCsvCell('dijo "hola"')).toBe('"dijo ""hola"""');
    expect(escapeCsvCell('a;b')).toBe('a;b');
    expect(escapeCsvCell('a;b', ';')).toBe('"a;b"');
    expect(escapeCsvCell('dos\nlíneas')).toBe('"dos\nlíneas"');
    expect(escapeCsvCell('normal')).toBe('normal');
    // Un texto que ya trae apóstrofo + fórmula se protege igual, para que la lectura sea su inversa exacta.
    expect(escapeCsvCell("'=x")).toBe("''=x");
    for (const text of ['=SUMA(A1)', '-10% descuento', '+propina', '@casa', "'=x", "''-y", "it's", "'hola", 'normal', '']) {
      expect(unprotectCsvText(escapeCsvCell(text, ';'))).toBe(text);
    }
    expect(escapeCsvCell('')).toBe('');
  });

  it('exporta todas las columnas, del más antiguo al más reciente, con CRLF y BOM', async () => {
    const pen = await makeAccount({ name: 'Banco, principal' });
    const usd = await makeAccount({ name: 'Dólares', currency: 'USD' });
    await createTransaction({ type: 'expense', date: '2026-02-01', amount: 1_250, accountId: pen.id, categoryId: FOOD, note: '=HYPERLINK("http://x")', tags: ['a', 'b'] });
    await createTransaction({ type: 'income', date: '2026-01-05', amount: 500_000, accountId: pen.id, categoryId: SALARY, note: 'Sueldo' });
    await createTransfer({ date: '2026-02-02', amount: 37_500, fromAccountId: pen.id, toAccountId: usd.id, toAmount: 10_005 });

    const csv = await exportTransactionsCsv();
    expect(csv.startsWith(BOM)).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines).toEqual([
      CSV_EXPORT_COLUMNS.join(','),
      '2026-01-05,Ingreso,5000.00,PEN,"Banco, principal",,,,Sueldo,Sueldo,',
      '2026-02-01,Gasto,12.50,PEN,"Banco, principal",,,,Alimentación,"\'=HYPERLINK(""http://x"")",a;b',
      '2026-02-02,Transferencia,375.00,PEN,"Banco, principal",Dólares,100.05,USD,,,',
      '',
    ]);

    const filtered = await exportTransactionsCsv({ types: ['income'] }, { delimiter: ';', bom: false });
    expect(filtered).toBe(`${CSV_EXPORT_COLUMNS.join(';')}\r\n2026-01-05;Ingreso;5000.00;PEN;Banco, principal;;;;Sueldo;Sueldo;\r\n`);
    await expectCode(exportTransactionsCsv({}, { delimiter: '|' as ',' }), 'VALIDATION');
  });

  it('lo exportado se puede volver a leer e importar con los mismos importes', async () => {
    const source = await makeAccount();
    const target = await makeAccount();
    await createTransaction({ type: 'expense', date: '2026-02-01', amount: 1_999, accountId: source.id, categoryId: FOOD, note: 'Cena, "especial"\ncon salto', tags: ['x'] });
    await createTransaction({ type: 'income', date: '2026-02-03', amount: 7, accountId: source.id, note: '-raro' });
    const parsed = parseCsv(await exportTransactionsCsv());
    const result = await importCsv(parsed, {
      accountId: target.id,
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'typed', column: 2, typeColumn: 1 },
      noteColumn: 9,
      categoryColumn: 8,
      tagsColumn: 10,
    });
    expect(result).toEqual({ imported: 2, skippedInvalid: 0, skippedDuplicates: 0, createdCategories: 0 });
    const imported = await listTransactions({ accountIds: [target.id] }, { order: 'date_asc' });
    expect(imported.map((tx) => [tx.type, tx.amount, tx.categoryId, tx.note, tx.tags])).toEqual([
      ['expense', 1_999, FOOD, 'Cena, "especial"\ncon salto', ['x']],
      // El apóstrofo de la protección contra fórmulas se quita al leer: la nota vuelve idéntica.
      ['income', 7, undefined, '-raro', []],
    ]);
    expect(await getAccountBalance(target.id)).toBe(await getAccountBalance(source.id));
  });

  it('reimportar la exportación en la misma cuenta detecta como duplicadas las notas protegidas', async () => {
    const account = await makeAccount();
    await createTransaction({ type: 'expense', date: '2026-02-01', amount: 500, accountId: account.id, note: '=SUM(A1)' });
    await createTransaction({ type: 'expense', date: '2026-02-02', amount: 900, accountId: account.id, note: '-10% descuento' });
    await createTransaction({ type: 'income', date: '2026-02-03', amount: 100, accountId: account.id, note: '+propina' });
    const mapping: CsvMapping = {
      accountId: account.id,
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'typed', column: 2, typeColumn: 1 },
      noteColumn: 9,
    };
    const parsed = parseCsv(await exportTransactionsCsv());
    const preview = await previewCsvImport(parsed, mapping);
    expect(preview.rows.map((row) => [row.duplicate, row.draft?.note])).toEqual([
      [true, '=SUM(A1)'],
      [true, '-10% descuento'],
      [true, '+propina'],
    ]);
    expect(await importCsv(parsed, mapping)).toMatchObject({ imported: 0, skippedDuplicates: 3 });
  });
});

describe('csv: vista previa e importación', () => {
  const bankFile = [
    'Fecha;Descripción;Importe;Categoría;Etiquetas',
    '05/01/2026;Sueldo enero;5.000,00;Sueldo;',
    '06/01/2026;Supermercado;-123,45;ALIMENTACION;casa, comida',
    '31/02/2026;Fecha imposible;-10,00;;',
    '07/01/2026;Importe raro;doce;;',
    '08/01/2026;Cero;0,00;;',
    '09/01/2026;Veterinario;-80,5;Mascotas;',
    '10/01/2026;Peluquería canina;(20,00);mascotas;',
    ';Sin fecha;-1,00;;',
  ].join('\n');

  function mappingFor(accountId: string, overrides: Partial<CsvMapping> = {}): CsvMapping {
    return {
      accountId,
      dateColumn: 0,
      dateFormat: 'dd/MM/yyyy',
      amount: { mode: 'signed', column: 2 },
      noteColumn: 1,
      categoryColumn: 3,
      tagsColumn: 4,
      ...overrides,
    };
  }

  it('la vista previa marca errores por fila con su línea y no escribe nada', async () => {
    const account = await makeAccount();
    const before = await snapshot();
    const preview = await previewCsvImport(parseCsv(bankFile), mappingFor(account.id));
    expect(await snapshot()).toEqual(before);
    expect(preview).toMatchObject({ validCount: 4, errorCount: 4, duplicateCount: 0, newCategories: [] });
    expect(preview.rows.map((row) => [row.line, row.errors.length, row.draft?.type, row.draft?.amount])).toEqual([
      [2, 0, 'income', 500_000],
      [3, 0, 'expense', 12_345],
      [4, 1, undefined, undefined],
      [5, 1, undefined, undefined],
      [6, 1, undefined, undefined],
      [7, 0, 'expense', 8_050],
      [8, 0, 'expense', 2_000],
      [9, 1, undefined, undefined],
    ]);
    expect(preview.rows[0]?.draft).toEqual({ date: '2026-01-05', type: 'income', amount: 500_000, note: 'Sueldo enero', tags: [], categoryId: SALARY });
    expect(preview.rows[1]?.draft).toEqual({ date: '2026-01-06', type: 'expense', amount: 12_345, note: 'Supermercado', tags: ['casa', 'comida'], categoryId: FOOD });
    // Categoría desconocida con 'ignore': el movimiento queda sin categoría.
    expect(preview.rows[5]?.draft).not.toHaveProperty('categoryId');
    expect(preview.rows[5]?.draft).not.toHaveProperty('newCategoryName');
    expect(preview.rows[2]?.errors[0]).toContain('31/02/2026');
    expect(preview.rows[3]?.errors[0]).toContain('doce');
    expect(preview.rows[7]?.errors[0]).toBe('Falta la fecha.');
  });

  it('importa las filas válidas, crea categorías nuevas una sola vez y detecta duplicados', async () => {
    const account = await makeAccount();
    const mapping = mappingFor(account.id, { unknownCategories: 'create' });
    const parsed = parseCsv(bankFile);
    expect((await previewCsvImport(parsed, mapping)).newCategories).toEqual(['Mascotas']);

    const first = await importCsv(parsed, mapping);
    expect(first).toEqual({ imported: 4, skippedInvalid: 4, skippedDuplicates: 0, createdCategories: 1 });
    expect(await db.categories.count()).toBe(DEFAULT_CATEGORIES.length + 1);
    const pets = await db.categories.filter((category) => category.name === 'Mascotas').first();
    expect(pets).toMatchObject({ kind: 'expense', archived: false });
    const rows = await listTransactions({ accountIds: [account.id] }, { order: 'date_asc' });
    expect(rows.map((tx) => [tx.date, tx.type, tx.amount, tx.categoryId])).toEqual([
      ['2026-01-05', 'income', 500_000, SALARY],
      ['2026-01-06', 'expense', 12_345, FOOD],
      ['2026-01-09', 'expense', 8_050, pets?.id],
      ['2026-01-10', 'expense', 2_000, pets?.id],
    ]);
    expect(await getAccountBalance(account.id)).toBe(500_000 - 12_345 - 8_050 - 2_000);

    // Segunda importación del mismo archivo: todo duplicado.
    const preview = await previewCsvImport(parsed, mapping);
    expect(preview).toMatchObject({ validCount: 4, duplicateCount: 4, newCategories: [] });
    expect(await importCsv(parsed, mapping)).toEqual({ imported: 0, skippedInvalid: 4, skippedDuplicates: 4, createdCategories: 0 });
    expect(await db.transactions.count()).toBe(4);
    // Si se pide, los duplicados entran igualmente.
    expect((await importCsv(parsed, mapping, { skipDuplicates: false })).imported).toBe(4);
    expect(await db.transactions.count()).toBe(8);
    expect(await db.categories.count()).toBe(DEFAULT_CATEGORIES.length + 1);
  });

  it('modos de importe: columnas separadas, con tipo y signo invertido', async () => {
    const account = await makeAccount();
    const split = parseCsv('Fecha,Cargo,Abono\n2026-01-01,10.00,\n2026-01-02,,25.5\n2026-01-03,1,1\n2026-01-04,,\n2026-01-05,x,\n');
    const splitPreview = await previewCsvImport(split, {
      accountId: account.id,
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'split', incomeColumn: 2, expenseColumn: 1 },
    });
    expect(splitPreview.rows.map((row) => [row.draft?.type, row.draft?.amount, row.errors.length])).toEqual([
      ['expense', 1_000, 0],
      ['income', 2_550, 0],
      [undefined, undefined, 1],
      [undefined, undefined, 1],
      [undefined, undefined, 1],
    ]);

    const typed = parseCsv('Fecha,Tipo,Monto\n2026-01-01,Cargo,S/ 10.00\n2026-01-02,ABONO,"1,234.56"\n2026-01-03,???,5\n');
    const typedPreview = await previewCsvImport(typed, {
      accountId: account.id,
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'typed', column: 2, typeColumn: 1 },
    });
    expect(typedPreview.rows.map((row) => [row.draft?.type, row.draft?.amount])).toEqual([
      ['expense', 1_000],
      ['income', 123_456],
      [undefined, undefined],
    ]);

    const inverted = await previewCsvImport(parseCsv('Fecha,Importe\n2026-01-01,10\n2026-01-02,-3\n'), {
      accountId: account.id,
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'signed', column: 1, invert: true },
    });
    expect(inverted.rows.map((row) => [row.draft?.type, row.draft?.amount])).toEqual([
      ['expense', 1_000],
      ['income', 300],
    ]);
  });

  it('los decimales dependen de la moneda de la cuenta', async () => {
    const clp = await makeAccount({ currency: 'CLP' });
    const preview = await previewCsvImport(parseCsv('Fecha,Importe\n2026-01-01,-1.500\n2026-01-02,10.50\n'), {
      accountId: clp.id,
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'signed', column: 1 },
    });
    expect(preview.rows[0]?.draft).toMatchObject({ type: 'expense', amount: 1_500 });
    expect(preview.rows[1]?.errors).toHaveLength(1);
  });

  it('valida cuenta y mapeo antes de tocar nada', async () => {
    const account = await makeAccount();
    const parsed = parseCsv(bankFile);
    const before = await snapshot();
    await expectCode(importCsv(parsed, mappingFor('nope')), 'NOT_FOUND');
    await expectCode(importCsv(parsed, mappingFor(account.id, { dateColumn: 9 })), 'VALIDATION');
    await expectCode(importCsv(parsed, mappingFor(account.id, { dateColumn: -1 })), 'VALIDATION');
    await expectCode(importCsv(parsed, mappingFor(account.id, { dateFormat: 'yy' as 'yyyy-MM-dd' })), 'VALIDATION');
    await expectCode(importCsv(parsed, mappingFor(account.id, { amount: { mode: 'signed', column: 12 } })), 'VALIDATION');
    await expectCode(importCsv(parsed, mappingFor(account.id, { amount: { mode: 'split', incomeColumn: 2, expenseColumn: 2 } })), 'VALIDATION');
    await expectCode(importCsv(parsed, mappingFor(account.id, { noteColumn: 5 })), 'VALIDATION');
    await expectCode(importCsv(parsed, mappingFor(account.id, { unknownCategories: 'x' as 'create' })), 'VALIDATION');
    await expectCode(previewCsvImport(parsed, mappingFor(account.id, { tagsColumn: 99 })), 'VALIDATION');
    await archiveAccount(account.id);
    await expectCode(importCsv(parsed, mappingFor(account.id)), 'ARCHIVED');
    const after = await snapshot();
    expect(after.transactions).toEqual(before.transactions);
    expect(after.categories).toEqual(before.categories);
  });

  it('es atómica: si falla la escritura no queda ni la categoría nueva', async () => {
    const account = await makeAccount();
    const spy = vi.spyOn(db.transactions, 'bulkAdd').mockRejectedValueOnce(new Error('disco lleno'));
    await expect(importCsv(parseCsv(bankFile), mappingFor(account.id, { unknownCategories: 'create' }))).rejects.toThrow('disco lleno');
    spy.mockRestore();
    expect(await db.transactions.count()).toBe(0);
    expect(await db.categories.count()).toBe(DEFAULT_CATEGORIES.length);
  });

  it('una categoría nueva respeta el tipo del movimiento y los nombres largos dan error', async () => {
    const account = await makeAccount();
    const text = `Fecha,Importe,Categoría\n2026-01-01,10,Regalos\n2026-01-02,-10,Regalos\n2026-01-03,-10,REGALOS\n2026-01-04,-1,${'x'.repeat(41)}\n`;
    const mapping: CsvMapping = {
      accountId: account.id,
      dateColumn: 0,
      dateFormat: 'yyyy-MM-dd',
      amount: { mode: 'signed', column: 1 },
      categoryColumn: 2,
      unknownCategories: 'create',
    };
    const result = await importCsv(parseCsv(text), mapping);
    expect(result).toEqual({ imported: 3, skippedInvalid: 1, skippedDuplicates: 0, createdCategories: 2 });
    const created = await db.categories.filter((category) => category.name === 'Regalos').toArray();
    expect(created.map((category) => category.kind).sort()).toEqual(['expense', 'income']);
    const expenseId = created.find((category) => category.kind === 'expense')?.id;
    expect((await listTransactions({ types: ['expense'] })).every((tx) => tx.categoryId === expenseId)).toBe(true);
  });
});
