import React from 'react';
import { it, expect, vi } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
vi.mock('@/lib/apiClient', () => ({
  apiClient: {
    auth: {}
  },
  clearToken: vi.fn(),
  getToken: vi.fn(),
  setToken: vi.fn()
}));
function Identity() {
  const {
    user
  } = useAuth();
  return <p>{user ? 'Sesión activa' : 'Sesión terminada'}</p>;
}
it('ends the visible session when the API reports revoked access', () => {
  render(<AuthProvider initialUser={{
    id: 'staff',
    role: 'Administrador'
  }}><Identity /></AuthProvider>);
  expect(screen.getByText('Sesión activa')).toBeTruthy();
  act(() => window.dispatchEvent(new Event('labg40:session-ended')));
  expect(screen.getByText('Sesión terminada')).toBeTruthy();
  cleanup();
});
