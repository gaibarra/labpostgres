import React from 'react';
import { beforeEach, afterEach, describe, test, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AIAssistDialog from '../AIAssistDialog';
import AIAssistEmailDialog from '../../marketing/email_marketing/AIAssistEmailDialog';
const state = vi.hoisted(() => ({ integrations: {} }));
vi.mock('@/contexts/SettingsContext', () => ({ useSettings: () => ({ settings: { integrations: state.integrations }, isLoading: false }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { profile: {} } }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/lib/apiClient', () => { const api = { post: vi.fn(), get: vi.fn() }; return { default: api, apiClient: api }; });
import apiClient from '@/lib/apiClient';
beforeEach(() => { state.integrations = { deepseekKeyConfigured: true }; vi.clearAllMocks(); });
afterEach(cleanup);
describe('provider availability in AI assistants', () => {
  test.each([{ deepseekKeyConfigured: true }, { openaiApiKeyConfigured: true }])('studies work with a masked configured provider: %j', integrations => {
    state.integrations = integrations;
    render(<AIAssistDialog isOpen onOpenChange={vi.fn()} onGenerationSuccess={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Estudio'), { target: { value: 'Perfil tiroideo' } });
    expect(screen.getByRole('button', { name: 'Generar Detalles' })).toBeEnabled();
    expect(screen.queryByText('Falta configurar IA')).not.toBeInTheDocument();
  });
  test('DeepSeek-only study starts a job without sending credentials', () => {
    apiClient.post.mockReturnValue(new Promise(() => {}));
    render(<AIAssistDialog isOpen onOpenChange={vi.fn()} onGenerationSuccess={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Estudio'), { target: { value: 'Perfil tiroideo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar Detalles' }));
    expect(apiClient.post).toHaveBeenCalledWith('/ai/generate-study-details/async', { studyName: 'Perfil tiroideo' }, expect.any(Object));
  });
  test('studies explain both choices when neither provider is configured', () => {
    state.integrations = {};
    render(<AIAssistDialog isOpen onOpenChange={vi.fn()} onGenerationSuccess={vi.fn()} />);
    expect(screen.getByText('Falta configurar IA')).toBeInTheDocument();
    expect(screen.getByText(/Configura OpenAI o DeepSeek/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generar Detalles' })).toBeDisabled();
  });
  test('email assistant exposes its form with only a saved DeepSeek key', () => {
    render(<MemoryRouter><AIAssistEmailDialog open onOpenChange={vi.fn()} onContentGenerated={vi.fn()} /></MemoryRouter>);
    expect(screen.getByLabelText('Tema Principal')).toBeInTheDocument();
    expect(screen.queryByText('Proveedor de IA no configurado')).not.toBeInTheDocument();
  });
  test('email assistant explains both choices when neither provider is configured', () => {
    state.integrations = {};
    render(<MemoryRouter><AIAssistEmailDialog open onOpenChange={vi.fn()} onContentGenerated={vi.fn()} /></MemoryRouter>);
    expect(screen.getByText('Proveedor de IA no configurado')).toBeInTheDocument();
    expect(screen.getByText(/primero debes configurar tu clave API de OpenAI o DeepSeek/)).toBeInTheDocument();
  });
});
