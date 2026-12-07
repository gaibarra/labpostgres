import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OrdersTable from '@/components/modules/orders/OrdersTable.jsx';

const sampleOrders = [
  { id: 'o1', folio: 'F001', order_date: new Date().toISOString(), patient_name: 'Paciente 1', status: 'Pendiente', total_price: 100 },
  { id: 'o2', folio: 'F002', order_date: new Date().toISOString(), patient_name: 'Paciente 2', status: 'Concluida', total_price: 200 },
];

describe('OrdersTable highlight', () => {
  beforeEach(() => { /* no-op */ });
  afterEach(() => cleanup());

  it('marca la fila cuyo id coincide con highlightId', () => {
    render(<OrdersTable orders={sampleOrders} isLoading={false} highlightId="o2" onEdit={()=>{}} onDelete={()=>{}} onOpenModal={()=>{}} />);
    const highlighted = document.querySelector('[data-highlighted="true"]');
    expect(highlighted).not.toBeNull();
    expect(highlighted?.id).toBe('order-o2');
    expect(highlighted?.className).toMatch(/ring-primary/);
  });

  it('no marca ninguna fila si highlightId no coincide', () => {
    render(<OrdersTable orders={sampleOrders} isLoading={false} highlightId="zzz" onEdit={()=>{}} onDelete={()=>{}} onOpenModal={()=>{}} />);
    const highlighted = document.querySelector('[data-highlighted="true"]');
    expect(highlighted).toBeNull();
  });
});


describe('OrdersTable actions', () => {
  afterEach(cleanup);
  it('opens results for the selected order directly', async () => {
    const onOpenModal = vi.fn();
    render(<OrdersTable orders={sampleOrders} onOpenModal={onOpenModal} />);
    await userEvent.click(screen.getByRole('button', { name: 'Registrar resultados de F001' }));
    expect(onOpenModal).toHaveBeenCalledWith('results', sampleOrders[0]);
  });
  it('canceling deletion preserves the order and returns to usable actions', async () => {
    const onDelete = vi.fn(), onOpenModal = vi.fn();
    render(<OrdersTable orders={sampleOrders} onDelete={onDelete} onOpenModal={onOpenModal} />);
    await userEvent.click(screen.getByRole('button', { name: 'Acciones de F001' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Eliminar Orden' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('F001');
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Registrar resultados de F001' }));
    expect(onOpenModal).toHaveBeenCalledWith('results', sampleOrders[0]);
  });
  it('keeps deletion disabled for concluded orders', async () => {
    render(<OrdersTable orders={sampleOrders} />);
    await userEvent.click(screen.getByRole('button', { name: 'Acciones de F002' }));
    expect(screen.getByRole('menuitem', { name: 'Eliminar Orden' })).toHaveAttribute('aria-disabled', 'true');
  });
});
