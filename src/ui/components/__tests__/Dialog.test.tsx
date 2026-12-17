import { fireEvent, render, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { Confirm } from '../Dialog';

describe('Confirm', () => {
  it('asks with a plain button when the step is not dangerous', async () => {
    const onOk = vi.fn();
    render(() => (
      <Confirm
        title="Try again?"
        body="Body"
        ok="Try again"
        cancel="Cancel"
        onOk={onOk}
        onCancel={vi.fn()}
      />
    ));
    const ok = screen.getByRole('button', { name: 'Try again' });
    expect(ok).toHaveClass('button-primary');
    await userEvent.click(ok);
    expect(onOk).toHaveBeenCalledOnce();
  });

  it('cancels, and closes when it goes away', async () => {
    const onCancel = vi.fn();
    const { unmount } = render(() => (
      <Confirm title="T" body="B" ok="OK" cancel="Cancel" onOk={vi.fn()} onCancel={onCancel} />
    ));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = screen.getByRole('alertdialog');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    unmount();
    expect(dialog).not.toHaveAttribute('open');
  });
});
