import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Dialog } from '@/components/Dialog';

function Example() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Delete note</button>
      <Dialog open={open} title="Delete this note?" onClose={() => setOpen(false)}>
        <p>This can’t be undone.</p>
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('opens with its title as the name, and closes with the Close button, focus going back', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const opener = screen.getByRole('button', { name: 'Delete note' });
    await user.click(opener);
    expect(screen.getByRole('dialog', { name: 'Delete this note?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('closes on Escape (the dialog’s cancel event)', async () => {
    render(<Example />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
