import React from 'react';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import OwnerPortalPage from '@/pages/OwnerPortalPage';
import PlatformPublicPage, { SubscriptionPage } from '@/pages/PlatformPublicPage';
const response = (body, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body
});
const overview = {
  contracts: [],
  finances: {
    debt_cents: 0,
    collected_cents: 0
  },
  alerts: [],
  tasks: [],
  jobs: []
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
});
it('owner login is independent of tenant authentication and requires the second factor', async () => {
  const fetch = vi.fn(async (url, opts = {}) => url.endsWith('/session') ? opts.method === 'POST' ? response({
    owner: {
      email: 'owner@example.test'
    },
    csrf: 'secret'
  }) : response({}, 401) : response(overview));
  vi.stubGlobal('fetch', fetch);
  render(<OwnerPortalPage />);
  await screen.findByRole('heading', {
    name: 'Administra el crecimiento'
  });
  fireEvent.change(screen.getByLabelText('Correo del propietario'), {
    target: {
      value: 'owner@example.test'
    }
  });
  fireEvent.change(screen.getByLabelText('Contraseña'), {
    target: {
      value: 'StrongPassword123!'
    }
  });
  fireEvent.change(screen.getByLabelText('Código del autenticador o de recuperación'), {
    target: {
      value: '123456'
    }
  });
  fireEvent.submit(screen.getByRole('button', {
    name: 'Entrar al portal'
  }).closest('form'));
  await screen.findByRole('heading', {
    name: 'Resumen'
  });
  expect(fetch.mock.calls.every(([url]) => url.startsWith('/api/platform'))).toBe(true);
  const call = fetch.mock.calls.find(([url, o]) => url.endsWith('/session') && o.method === 'POST');
  expect(JSON.parse(call[1].body).code).toBe('123456');
  expect(call[1].headers.Authorization).toBeUndefined();
});
it('session expiration clears owner data instead of keeping a privileged page open', async () => {
  let expired = false;
  vi.stubGlobal('fetch', vi.fn(async url => expired ? response({
    error: 'Sesión vencida'
  }, 401) : response(url.endsWith('/session') ? {
    owner: {
      email: 'owner@example.test'
    },
    csrf: 'token'
  } : overview)));
  render(<OwnerPortalPage />);
  await screen.findByRole('heading', {
    name: 'Resumen'
  });
  expired = true;
  fireEvent.click(screen.getByRole('button', {
    name: 'Actualizar'
  }));
  await screen.findByRole('heading', {
    name: 'Administra el crecimiento'
  });
  expect(screen.queryByText('Saldo pendiente')).not.toBeInTheDocument();
});
it('does not auto-send a promotional message when generating a presentation', async () => {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, o = {}) => {
    calls.push([url, o]);
    if (url.endsWith('/session')) return response({
      owner: {
        email: 'owner@example.test'
      },
      csrf: 'token'
    });
    if (url.endsWith('/overview')) return response(overview);
    if (url.endsWith('/cities')) return response([{
      id: 'city',
      name: 'Mérida',
      state: 'Yucatán'
    }]);
    if (url.endsWith('/presentation')) return response({
      url: 'https://labg40.com/conoce-labg40#abc',
      message: 'Hola'
    });
    return response([{
      id: 'p',
      name: 'Laboratorio prueba',
      stage: 'verified',
      city_name: 'Mérida',
      source_url: 'https://example.test',
      presentation_opens: 0
    }]);
  }));
  render(<OwnerPortalPage />);
  await screen.findByRole('heading', {
    name: 'Resumen'
  });
  fireEvent.click(screen.getByRole('button', {
    name: 'Prospectos',
    exact: true
  }));
  fireEvent.click(await screen.findByRole('button', {
    name: 'Presentación',
    exact: true
  }));
  await screen.findByRole('heading', {
    name: 'Presentación personalizada'
  });
  const writes = calls.filter(([, o]) => o.method === 'POST');
  expect(writes).toHaveLength(1);
  expect(writes[0][0]).toBe('/api/platform/prospects/p/presentation');
  expect(writes[0][1].headers['X-Platform-CSRF']).toBe('token');
});
it('activation uses a fragment token and enforces password confirmation', async () => {
  window.history.replaceState(null, '', '/activar-laboratorio#activation-token');
  const fetch = vi.fn(async () => response({
    login_url: '/login?tenant=lab_merida'
  }));
  vi.stubGlobal('fetch', fetch);
  render(<PlatformPublicPage />);
  fireEvent.change(screen.getByLabelText('Contraseña (al menos 12 caracteres)'), {
    target: {
      value: 'StrongPassword123!'
    }
  });
  fireEvent.change(screen.getByLabelText('Repite tu contraseña'), {
    target: {
      value: 'DifferentPassword123!'
    }
  });
  fireEvent.submit(screen.getByRole('button', {
    name: 'Crear acceso'
  }).closest('form'));
  expect(screen.getByRole('alert')).toHaveTextContent('no coinciden');
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Repite tu contraseña'), {
    target: {
      value: 'StrongPassword123!'
    }
  });
  fireEvent.submit(screen.getByRole('button', {
    name: 'Crear acceso'
  }).closest('form'));
  expect(await screen.findByRole('link', {
    name: 'Acceso creado. Entrar a mi laboratorio'
  })).toHaveAttribute('href', '/login?tenant=lab_merida');
  expect(fetch.mock.calls[0][0]).toBe('/api/platform-public/activate');
});
it('payment return does not mark an invoice paid and pending payments cannot be repeated', async () => {
  window.history.replaceState(null, '', '/suscripcion?status=approved');
  vi.stubGlobal('fetch', vi.fn(async () => response({
    contract: {
      slug: 'laboratorio',
      state: 'active',
      price_cents: 50000
    },
    invoices: [{
      id: 'i',
      period_start: '2026-12-01',
      period_end: '2027-01-01',
      status: 'processing',
      amount_cents: 50000
    }],
    mercadopago: {
      enabled: true
    }
  })));
  render(<SubscriptionPage />);
  await screen.findByText('Pago en proceso');
  expect(screen.getByRole('button', {
    name: 'Pagar período'
  })).toBeDisabled();
  expect(screen.queryByText('Pagado')).not.toBeInTheDocument();
});
it('presentation opens are distinct from video completion and use no tenant API', async () => {
  window.history.replaceState(null, '', '/conoce-labg40#presentation-token');
  const fetch = vi.fn(async () => response({
    name: 'Laboratorio prueba',
    default_price_cents: 50000
  }));
  vi.stubGlobal('fetch', fetch);
  render(<PlatformPublicPage />);
  await screen.findByRole('button', {
    name: 'Ver presentación'
  });
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls.map(c => c[0])).toEqual(['/api/platform-public/presentation', '/api/platform-public/presentation/open']);
  expect(screen.getByText(/Las condiciones de tu laboratorio/)).toBeInTheDocument();
});

it('directory searches all pages, keeps review filters and clears the query', async () => {
  const entry = { id: 'match', name: 'Clínica del Centro', kind: 'physician', phone: '9991234567', email: 'contacto@ejemplo.test', review_status: 'pending' };
  const fetch = vi.fn(async url => {
    const u = new URL(url, 'http://localhost');
    if (u.pathname.endsWith('/session')) return response({ owner: { email: 'owner@example.test' }, csrf: 'token' });
    if (u.pathname.endsWith('/overview')) return response(overview);
    if (u.pathname.endsWith('/cities')) return response([{ id: 'city', name: 'Mérida', state: 'Yucatán', entries: 251, verified: 0 }]);
    if (u.pathname.endsWith('/directory')) {
      if (u.searchParams.get('q') === 'inexistente') return response([]);
      if (u.searchParams.get('q')) return response([entry]);
      if (u.searchParams.get('offset') === '250') return response([{ ...entry, id: 'last', name: 'Último registro' }]);
      return response(Array.from({ length: 250 }, (_, n) => ({ ...entry, id: String(n), name: `Registro ${n}` })));
    }
    return response([]);
  });
  vi.stubGlobal('fetch', fetch);
  render(<OwnerPortalPage />);
  await screen.findByRole('heading', { name: 'Resumen' });
  fireEvent.click(screen.getByRole('button', { name: 'Directorio por ciudad', exact: true }));
  await screen.findByText('Registro 249');
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
  await screen.findByText('Último registro');
  fireEvent.change(screen.getByLabelText('Buscar en todos los campos'), { target: { value: 'contacto@ejemplo.test' } });
  fireEvent.submit(screen.getByRole('button', { name: 'Buscar', exact: true }).closest('form'));
  await screen.findByText('Clínica del Centro');
  expect(within(screen.getByRole('table')).getByText('contacto@ejemplo.test')).toBeInTheDocument();
  const searched = new URL(fetch.mock.calls.filter(([url]) => url.includes('/directory?')).at(-1)[0], 'http://localhost');
  expect(Object.fromEntries(searched.searchParams)).toEqual({ city_id: 'city', status: 'pending', q: 'contacto@ejemplo.test', offset: '0' });
  fireEvent.change(screen.getByLabelText('Revisión'), { target: { value: '' } });
  await waitFor(() => expect(fetch.mock.calls.at(-1)[0]).toContain('status=&q=contacto'));
  fireEvent.change(screen.getByLabelText('Buscar en todos los campos'), { target: { value: 'inexistente' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar', exact: true }));
  await screen.findByText(/No hay coincidencias/);
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar búsqueda' }));
  await screen.findByText('Registro 0');
  expect(screen.getByLabelText('Buscar en todos los campos')).toHaveValue('');
  expect(fetch.mock.calls.at(-1)[0]).toContain('q=&offset=0');
});
