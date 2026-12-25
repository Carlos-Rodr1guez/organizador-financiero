import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Minor } from '@/domain/types';
import {
  Button,
  ConfirmDialog,
  Dialog,
  ErrorBoundary,
  Field,
  FormatProvider,
  Input,
  Menu,
  Money,
  MoneyInput,
  MonthPicker,
  ProgressBar,
  progressState,
  SegmentedControl,
  ToastProvider,
  useToast,
} from '@/ui';

/** Los espacios de `Intl` pueden ser duros o estrechos: se normalizan para comparar. */
function plain(text: string | null | undefined): string {
  return (text ?? '').replace(/[\u00a0\u202f]/g, ' ');
}

describe('Money', () => {
  it('pinta el importe con la moneda y el tono según el signo', () => {
    const { container } = render(
      <FormatProvider locale="es-PE" baseCurrency="PEN">
        <Money amount={-123450} tone="auto" />
      </FormatProvider>,
    );
    const money = container.querySelector('.ui-money');
    expect(plain(money?.textContent)).toContain('1,234.50');
    expect(plain(money?.textContent)).toContain('S/');
    expect(money).toHaveClass('ui-money--negative');
  });
});

describe('MoneyInput', () => {
  function Harness({ initial = null }: { initial?: Minor | null }) {
    const [value, setValue] = useState<Minor | null>(initial);
    return (
      <>
        <Field label="Importe">
          <MoneyInput value={value} onChange={setValue} currency="PEN" />
        </Field>
        <output data-testid="value">{value === null ? 'null' : String(value)}</output>
        <button type="button" onClick={() => setValue(500)}>
          Poner 5
        </button>
      </>
    );
  }

  it('entrega céntimos aceptando coma o punto y nunca floats', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText('Importe');
    await user.type(input, '12,5');
    expect(screen.getByTestId('value')).toHaveTextContent('1250');
    await user.clear(input);
    await user.type(input, '0.1');
    expect(screen.getByTestId('value')).toHaveTextContent('10');
  });

  it('marca el texto inválido y entrega null sin borrar lo escrito', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText('Importe');
    await user.type(input, '12,345678');
    expect(screen.getByTestId('value')).toHaveTextContent('null');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveValue('12,345678');
  });

  it('no convierte en miles un dígito de más tras el separador decimal del formato regional', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText('Importe');
    await user.type(input, '1.23');
    expect(screen.getByTestId('value')).toHaveTextContent('123');
    await user.type(input, '4');
    expect(input).toHaveValue('1.234');
    expect(screen.getByTestId('value')).toHaveTextContent('null');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    // La coma es el agrupador en es-PE: «1,234» sí es mil doscientos treinta y cuatro.
    await user.clear(input);
    await user.type(input, '1,234');
    expect(screen.getByTestId('value')).toHaveTextContent('123400');
  });

  it('rechaza negativos salvo que se permitan', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByLabelText('Importe'), '-5');
    expect(screen.getByTestId('value')).toHaveTextContent('null');
  });

  it('agrupa al salir, muestra el decimal plano al entrar y sigue al valor externo', async () => {
    const user = userEvent.setup();
    render(<Harness initial={123450} />);
    const input = screen.getByLabelText('Importe');
    expect(input).toHaveValue('1,234.50');
    await user.click(input);
    expect(input).toHaveValue('1234.50');
    await user.tab();
    expect(input).toHaveValue('1,234.50');
    await user.click(screen.getByRole('button', { name: 'Poner 5' }));
    expect(input).toHaveValue('5.00');
  });
});

describe('Field', () => {
  it('enlaza etiqueta, ayuda y error con el control', () => {
    render(
      <Field label="Nombre" hint="Como aparece en tu banco" error="Escribe un nombre" required>
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText(/Nombre/);
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Escribe un nombre Como aparece en tu banco');
  });
});

describe('Dialog', () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Abrir
        </button>
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          title="Nueva cuenta"
          footer={<Button onClick={() => setOpen(false)}>Guardar</Button>}
        >
          <Field label="Nombre">
            <Input />
          </Field>
        </Dialog>
      </>
    );
  }

  it('lleva el foco al primer campo, lo atrapa y lo devuelve al cerrar con Escape', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await user.click(opener);

    const dialog = screen.getByRole('dialog', { name: 'Nueva cuenta' });
    expect(screen.getByLabelText('Nombre')).toHaveFocus();

    // El último control es «Guardar»; Tab vuelve al primero (Cerrar).
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Guardar' })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Cerrar' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: 'Guardar' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  function FormHarness({ onClose }: { onClose: () => void }) {
    return (
      <Dialog open onClose={onClose} title="Nueva meta" onSubmit={() => undefined}>
        <Field label="Nombre">
          <Input />
        </Field>
      </Dialog>
    );
  }

  it('un formulario sin tocar se cierra con Escape o con un clic en el fondo', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<FormHarness onClose={onClose} />);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    const backdrop = document.querySelector('.ui-dialog__backdrop');
    if (!backdrop) throw new Error('falta el fondo');
    await user.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('con cambios sin guardar el fondo no cierra y Escape o la X piden confirmar', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<FormHarness onClose={onClose} />);
    await user.type(screen.getByLabelText('Nombre'), 'Viaje');

    const backdrop = document.querySelector('.ui-dialog__backdrop');
    if (!backdrop) throw new Error('falta el fondo');
    await user.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    const confirm = screen.getByRole('alertdialog', { name: '¿Descartar los cambios?' });
    expect(onClose).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Seguir editando' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Viaje');

    await user.click(screen.getByRole('button', { name: 'Cerrar' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Descartar cambios' }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ConfirmDialog', () => {
  it('enfoca Cancelar, y si la acción falla muestra el motivo y sigue abierto', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onConfirm = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('La cuenta tiene movimientos.'))
      .mockResolvedValueOnce(undefined);
    render(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={onConfirm}
        title="¿Eliminar la cuenta?"
        description="No se puede deshacer."
      />,
    );
    const dialog = screen.getByRole('alertdialog', { name: '¿Eliminar la cuenta?' });
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();

    await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    expect(await within(dialog).findByText('La cuenta tiene movimientos.')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    expect(onConfirm).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Menu', () => {
  it('se abre, se recorre con flechas y ejecuta la acción elegida', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <Menu
        label="Acciones de Ahorros"
        items={[
          { id: 'edit', label: 'Editar', onSelect: onEdit },
          { id: 'delete', label: 'Eliminar', onSelect: onDelete, danger: true },
        ]}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Acciones de Ahorros' });
    await user.click(trigger);
    expect(screen.getByRole('menuitem', { name: 'Editar' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Eliminar' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onEdit).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('SegmentedControl', () => {
  it('cambia con clic y con flechas', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState<'expense' | 'income'>('expense');
      return (
        <SegmentedControl
          label="Tipo"
          value={value}
          onChange={setValue}
          options={[
            { value: 'expense', label: 'Gasto' },
            { value: 'income', label: 'Ingreso' },
          ]}
        />
      );
    }
    render(<Harness />);
    await user.click(screen.getByRole('radio', { name: 'Ingreso' }));
    expect(screen.getByRole('radio', { name: 'Ingreso' })).toBeChecked();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Gasto' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Gasto' })).toHaveFocus();
  });
});

describe('MonthPicker', () => {
  it('avanza, retrocede y permite elegir un mes en la rejilla', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MonthPicker value="2026-01" onChange={onChange} max="2026-03" />);
    await user.click(screen.getByRole('button', { name: 'Mes anterior' }));
    expect(onChange).toHaveBeenLastCalledWith('2025-12');
    await user.click(screen.getByRole('button', { name: 'Mes siguiente' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-02');

    await user.click(screen.getByRole('button', { name: /enero de 2026/i }));
    const panel = screen.getByRole('dialog', { name: 'Elegir mes' });
    expect(within(panel).getByRole('button', { name: /abril de 2026/i })).toBeDisabled();
    await user.click(within(panel).getByRole('button', { name: /marzo de 2026/i }));
    expect(onChange).toHaveBeenLastCalledWith('2026-03');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('ProgressBar', () => {
  it('clasifica el avance de un tope y de una meta', () => {
    expect(progressState(0, 1000)).toBe('empty');
    expect(progressState(500, 1000)).toBe('normal');
    expect(progressState(900, 1000)).toBe('warning');
    expect(progressState(1000, 1000)).toBe('warning');
    expect(progressState(1001, 1000)).toBe('exceeded');
    expect(progressState(10, 0)).toBe('exceeded');
    expect(progressState(500, 1000, 'goal')).toBe('normal');
    expect(progressState(1200, 1000, 'goal')).toBe('complete');
  });

  it('anuncia el exceso', () => {
    render(<ProgressBar label="Gasto en Ocio" value={1500} max={1000} />);
    const bar = screen.getByRole('progressbar', { name: 'Gasto en Ocio' });
    expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(bar).toHaveAttribute('aria-valuetext', '150 %, excedido');
  });
});

describe('Toast', () => {
  it('muestra el aviso y ejecuta su acción', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();
    function Trigger() {
      const toast = useToast();
      return (
        <button
          type="button"
          onClick={() =>
            toast.success('Movimiento eliminado', { action: { label: 'Deshacer', onClick: onUndo } })
          }
        >
          Eliminar
        </button>
      );
    }
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(screen.getByRole('status')).toHaveTextContent('Movimiento eliminado');
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Movimiento eliminado')).not.toBeInTheDocument();
  });
});

describe('ErrorBoundary', () => {
  it('muestra el error con salidas y permite reintentar', async () => {
    const user = userEvent.setup();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let fail = true;
    function Flaky() {
      if (fail) throw new Error('Falta el tipo de cambio de USD.');
      return <p>Contenido listo</p>;
    }
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Falta el tipo de cambio de USD.');
    expect(screen.getByRole('button', { name: 'Recargar la aplicación' })).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(screen.getByText('Contenido listo')).toBeInTheDocument();
    consoleError.mockRestore();
  });
});
