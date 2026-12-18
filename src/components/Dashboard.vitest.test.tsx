// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';

describe('GetOnIt App in Local Demo Mode', () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('seeds Hack Day 2026 — Sprint 1 once and renders metrics, members, and overdue task', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { name: /Hack Day 2026 — Sprint 1/i })).toBeTruthy();
    expect(screen.getAllByText(/Local Demo Mode/i).length).toBeGreaterThan(0);

    expect(screen.getByTestId('metric-total').textContent).toBe('5');
    expect(screen.getByTestId('metric-overdue').textContent).toBe('1');
    expect(screen.getByTestId('metric-completed').textContent).toBe('1');

    // Overdue task is rendered with explicit accessible "Overdue" text
    expect(screen.getByText(/Overdue 2d/i)).toBeTruthy();
  });

  it('validates task form inputs and shows helpful errors when title is empty', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: /Hack Day 2026 — Sprint 1/i });

    const addTaskBtn = screen.getByRole('button', { name: /^Add Task$/i });
    fireEvent.click(addTaskBtn);

    const submitBtn = screen.getAllByRole('button', { name: /^Add Task$/i }).at(-1)!;
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/Task title must be at least 2 characters/i)).toBeTruthy();
  });

  it('auto-generates a shareable portal link when adding a team member', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: /Hack Day 2026 — Sprint 1/i });

    fireEvent.click(screen.getByRole('button', { name: /Team \(3\)/i }));

    fireEvent.change(screen.getByLabelText(/Member Name/i), { target: { value: 'Priya Nair' } });
    fireEvent.change(screen.getByLabelText(/Role/i), { target: { value: 'ML Engineer' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Member & Generate Link/i }));

    const linkBanner = await screen.findByTestId('generated-portal-link-card');
    expect(linkBanner.textContent).toMatch(/Portal link generated for Priya Nair/i);

    const linkInput = screen.getByRole('textbox', {
      name: /Portal link for Priya Nair/i,
    }) as HTMLInputElement;
    expect(linkInput.value).toMatch(/\?portal=/);
  });

  it('supports Group Chat and 1-on-1 Direct Messaging inside Team Chat drawer', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: /Hack Day 2026 — Sprint 1/i });

    fireEvent.click(screen.getByRole('button', { name: /Team Chat/i }));

    expect(await screen.findByText(/Team Group Chat/i)).toBeTruthy();
    const input = screen.getByLabelText(/^Message$/i);
    fireEvent.change(input, { target: { value: 'Sync at 4 PM sharp' } });
    fireEvent.click(screen.getByRole('button', { name: /Send message/i }));

    expect(await screen.findByText(/Sync at 4 PM sharp/i)).toBeTruthy();

    // Switch to individual 1-on-1 Direct Message with Maya Chen
    const chatBox = screen.getByTestId('team-chatbox');
    fireEvent.click(within(chatBox).getByRole('button', { name: /Maya Chen/i }));
    expect(await screen.findByText(/Direct Chat · Maya Chen/i)).toBeTruthy();

    const dmInput = screen.getByLabelText(/^Message$/i);
    fireEvent.change(dmInput, { target: { value: 'Ping on RAG latency?' } });
    fireEvent.click(screen.getByRole('button', { name: /Send message/i }));

    expect(await screen.findByText(/Ping on RAG latency\?/i)).toBeTruthy();
  });
});

