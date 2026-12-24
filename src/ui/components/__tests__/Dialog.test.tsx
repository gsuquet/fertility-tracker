import { fireEvent, render, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { Confirm, Dialog } from '../Dialog';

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

describe('Dialog', () => {
  it('stays open when the browser closes it at a repeated Escape', () => {
    const { unmount } = render(() => (
      <Dialog labelledBy="t" onClose={vi.fn()}>
        <h2 id="t">Title</h2>
      </Dialog>
    ));
    const dialog = screen.getByRole('dialog') as HTMLDialogElement;
    dialog.close();
    fireEvent(dialog, new Event('close'));
    expect(dialog).toHaveAttribute('open');
    unmount();
    fireEvent(dialog, new Event('close'));
    expect(dialog).not.toHaveAttribute('open');
  });

  it('closes a sheet with a drag down of its header on a phone', () => {
    vi.mocked(window.matchMedia).mockImplementation(
      query => ({ matches: true, media: query }) as MediaQueryList
    );
    const onClose = vi.fn();
    render(() => (
      <Dialog labelledBy="t" onClose={onClose} class="sheet">
        <header id="t">Title</header>
      </Dialog>
    ));
    const header = screen.getByText('Title');
    for (const [type, y] of [
      ['pointerdown', 0],
      ['pointermove', 500],
      ['pointerup', 500],
    ] as const) {
      const event = new MouseEvent(type, { bubbles: true, clientY: y });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'touch' } });
      header.dispatchEvent(event);
    }
    expect(onClose).toHaveBeenCalled();
  });
});
