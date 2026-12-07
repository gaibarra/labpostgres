import React from 'react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Administration from '../../Administration';
import UserManagement from '../UserManagement';
import BranchManagement from '../BranchManagement';
import RolesAndPermissions from '../RolesAndPermissions';
import GeneralSettings from '../GeneralSettings';
import SystemAuditLog from '../SystemAuditLog';
import { apiClient } from '@/lib/apiClient';
vi.mock('@/lib/apiClient', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn()
  }
}));
vi.mock('@/contexts/SettingsContext', () => ({
  useSettings: () => ({
    refreshSettings: vi.fn().mockResolvedValue()
  })
}));
const permissions = {
  manage_users: true,
  manage_roles: true,
  manage_branches: true,
  view_audit_log: true,
  export_audit: true,
  settings: true
};
const role = {
  role_name: 'Lectura',
  label: 'Consulta',
  permissions: {
    patients: ['read']
  },
  revision: 1,
  color_class: 'teal'
};
const config = {
  revision: 1,
  labInfo: {
    name: 'Laboratorio real'
  },
  uiSettings: {
    logoUrl: '/logo.png'
  },
  reportSettings: {},
  regionalSettings: {
    timeZone: 'UTC',
    currencyCode: 'MXN',
    currencySymbol: '$'
  },
  integrations: {
    openaiApiKeyConfigured: true,
    smtp: {
      passwordConfigured: true,
      host: 'smtp.test'
    }
  }
};
const show = node => render(<MemoryRouter>{node}</MemoryRouter>);
beforeEach(() => {
  vi.clearAllMocks();
  apiClient.get.mockImplementation(async path => {
    if (path === '/administration/access') return permissions;
    if (path === '/roles/options' || path === '/roles') return [role];
    if (path === '/roles/catalog') return [{
      key: 'patients',
      label: 'Pacientes',
      actions: ['read', 'update']
    }];
    if (path.startsWith('/users?page')) return {
      data: [],
      meta: {
        total: 0,
        page: 1,
        totalPages: 1
      }
    };
    if (path === '/branches') return [];
    if (path === '/config/administration') return config;
    if (path.startsWith('/audit?')) return {
      items: [],
      total: 0,
      page: 0,
      pageSize: 25
    };
    if (path.startsWith('/audit/')) return [];
    return {};
  });
});
afterEach(cleanup);
it('overview hides unauthorized actions and uses actual counts', async () => {
  apiClient.get.mockResolvedValue({
    permissions: {
      manage_users: true
    },
    users: {
      active: 7,
      inactive: 2
    }
  });
  show(<Administration />);
  expect(await screen.findByText('7')).toBeTruthy();
  expect(screen.getByRole('heading', {
    name: 'Personal del laboratorio'
  })).toBeTruthy();
  expect(screen.queryByRole('heading', {
    name: 'Roles y permisos'
  })).toBeNull();
});
it('empty branches do not create demonstration data', async () => {
  show(<BranchManagement />);
  await screen.findByText('Aún no hay sucursales registradas');
  expect(apiClient.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {
    name: 'Nueva sucursal'
  }));
  expect(screen.getByLabelText('Dirección').value).toBe('');
});
it('failed user creation keeps the dialog and entered values', async () => {
  apiClient.post.mockRejectedValue(new Error('El correo ya existe.'));
  show(<UserManagement />);
  await screen.findByRole('button', {
    name: 'Nuevo usuario'
  });
  fireEvent.click(screen.getByRole('button', {
    name: 'Nuevo usuario'
  }));
  for (const [label, value] of [['Nombre', 'Nombre'], ['Apellido', 'Apellido'], ['Correo', 'test@example.test'], [/^Contraseña inicial/, 'Initial-123']]) fireEvent.change(screen.getByLabelText(label, {
    exact: true
  }), {
    target: {
      value
    }
  });
  fireEvent.change(screen.getByLabelText('Rol', {
    exact: true
  }), {
    target: {
      value: 'Lectura'
    }
  });
  fireEvent.submit(document.querySelector('form'));
  expect(await screen.findByText('El correo ya existe.')).toBeTruthy();
  expect(screen.getByLabelText('Nombre', {
    exact: true
  }).value).toBe('Nombre');
  expect(screen.getByRole('dialog')).toBeTruthy();
});
it('roles submit the displayed permissions and optimistic version', async () => {
  apiClient.put.mockImplementation(async (_path, payload) => ({
    ...role,
    ...payload,
    revision: 2
  }));
  show(<RolesAndPermissions />);
  fireEvent.click(await screen.findByLabelText('Editar'));
  fireEvent.click(screen.getByRole('button', {
    name: 'Guardar rol'
  }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/roles/Lectura', expect.objectContaining({
    expected_version: 1,
    permissions: {
      patients: ['read', 'update']
    }
  })));
});
it('settings save only the active section, retain timezone and avoid sending credentials', async () => {
  apiClient.put.mockResolvedValue({
    ...config,
    revision: 2,
    labInfo: {
      name: 'Nombre nuevo'
    }
  });
  show(<GeneralSettings />);
  fireEvent.change(await screen.findByLabelText('Nombre Comercial del Laboratorio'), {
    target: {
      value: 'Nombre nuevo'
    }
  });
  fireEvent.submit(document.querySelector('form'));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalled());
  const [path, body] = apiClient.put.mock.calls[0];
  expect(path).toBe('/config/section/labInfo');
  expect(body.expected_version).toBe(1);
  expect(body.value.name).toBe('Nombre nuevo');
  expect(body).not.toHaveProperty('integrations');
  fireEvent.click(screen.getByRole('button', {
    name: 'Región y horarios'
  }));
  expect(screen.getByLabelText('Zona horaria').value).toBe('UTC');
});
it('changing a settings section protects pending edits', async () => {
  show(<GeneralSettings />);
  fireEvent.change(await screen.findByLabelText('Nombre Comercial del Laboratorio'), {
    target: {
      value: 'Pendiente'
    }
  });
  fireEvent.click(screen.getByRole('button', {
    name: 'Región y horarios'
  }));
  expect(await screen.findByRole('heading', {
    name: '¿Descartar los cambios?'
  })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {
    name: 'Seguir editando'
  }));
  expect(screen.getByLabelText('Nombre Comercial del Laboratorio').value).toBe('Pendiente');
});
it('auditors see no destructive clearing action', async () => {
  show(<SystemAuditLog />);
  await screen.findByText('No hay movimientos para los filtros seleccionados.');
  expect(screen.queryByRole('button', {
    name: /limpiar|eliminar/i
  })).toBeNull();
  expect(screen.getByRole('button', {
    name: 'Exportar página'
  })).toBeDisabled();
});
it('legacy branch optional nulls are normalized before saving', async () => {
  const get = apiClient.get.getMockImplementation();
  apiClient.get.mockImplementation(path => path === '/branches' ? Promise.resolve([{id:'branch-1', name:'Matriz', address:'Domicilio real', city:'Ciudad', phone:'5512345678', state:null, email:null, manager_name:null, revision:1, is_active:true, is_main:true}]) : get(path));
  apiClient.put.mockResolvedValue({});
  show(<BranchManagement/>);
  fireEvent.click(await screen.findByRole('button',{name:'Editar sucursal'}));
  fireEvent.change(screen.getByLabelText('Nombre de la sucursal'),{target:{value:'Matriz actualizada'}});
  fireEvent.submit(document.querySelector('form'));
  await waitFor(()=>expect(apiClient.put).toHaveBeenCalledWith('/branches/branch-1',expect.objectContaining({expected_version:1,email:'',state:'',manager_name:''})));
});
it('DeepSeek shows its persisted protected state after saving and reopening settings', async () => {
  let current = structuredClone(config);
  apiClient.get.mockImplementation(async path => path === '/administration/access' ? permissions : current);
  apiClient.put.mockImplementation(async (path,body) => {
    expect(path).toBe('/config/section/integrations');
    expect(body.value.deepseekKey).toBe('synthetic-key');
    current={...current,revision:2,integrations:{...current.integrations,deepseekKeyConfigured:true}};
    return current;
  });
  const first=show(<GeneralSettings initialActiveTab="integrations"/>);
  const field=await screen.findByLabelText('DeepSeek API Key');
  fireEvent.change(field,{target:{value:'synthetic-key'}});
  expect(screen.getByText('DeepSeek: clave pendiente de guardar.')).toBeTruthy();
  fireEvent.submit(document.querySelector('form'));
  await screen.findByText('DeepSeek: clave guardada y protegida.');
  expect(screen.getByLabelText('DeepSeek API Key').value).toBe('');
  expect(screen.getByLabelText('DeepSeek API Key').placeholder).toContain('Clave guardada');
  first.unmount();
  show(<GeneralSettings initialActiveTab="integrations"/>);
  await screen.findByText('DeepSeek: clave guardada y protegida.');
  expect(screen.getByLabelText('DeepSeek API Key').value).toBe('');
});
it('a failed DeepSeek save retains the typed key and does not label it as saved', async () => {
  apiClient.put.mockRejectedValue(new Error('No se pudo guardar'));
  show(<GeneralSettings initialActiveTab="integrations"/>);
  fireEvent.change(await screen.findByLabelText('DeepSeek API Key'),{target:{value:'synthetic-key'}});
  fireEvent.submit(document.querySelector('form'));
  await screen.findByText('No se pudo guardar');
  expect(screen.getByLabelText('DeepSeek API Key').value).toBe('synthetic-key');
  expect(screen.queryByText('DeepSeek: clave guardada y protegida.')).toBeNull();
});
