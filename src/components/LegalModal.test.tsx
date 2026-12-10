import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LegalModal } from '../components/LegalModal';

afterEach(() => {
  cleanup();
});

describe('LegalModal component', () => {
  it('does not render when openTab is null', () => {
    render(
      <LegalModal
        openTab={null}
        onChangeTab={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders active tab content, switches tabs, and closes on Escape', () => {
    const onChangeTab = vi.fn();
    const onClose = vi.fn();

    render(
      <LegalModal
        openTab="terms"
        onChangeTab={onChangeTab}
        onClose={onClose}
      />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Quy tắc cộng đồng/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Chính sách bảo mật/i }));
    expect(onChangeTab).toHaveBeenCalledWith('privacy');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
