import { screen } from '@solidjs/testing-library';
import { STORAGE_LANGUAGE_KEY } from '../../../utils/storageKeys';
import { renderWithApp } from '../../test/render';
import { Stamp } from '../Stamp';

describe('Stamp', () => {
  it.each([
    ['RED', 'Red stamp, bleeding'],
    ['DARK_GREEN', 'Green stamp, dry day'],
    ['WHITE_BABY', 'White stamp with baby, fertile mucus'],
    ['LIGHT_GREEN_BABY_2', 'Light green stamp with baby, count of three, day 2'],
    ['YELLOW', 'Yellow stamp'],
    ['empty', 'No code'],
    ['none', 'No observation'],
  ] as const)('names the %s stamp', (kind, name) => {
    renderWithApp(() => <Stamp kind={kind} size={24} />);
    expect(screen.getByRole('img', { name })).toBeInTheDocument();
  });

  it('shows the Peak Day and intercourse marks, and the count', () => {
    localStorage.setItem(STORAGE_LANGUAGE_KEY, 'fr');
    const { container } = renderWithApp(() => (
      <Stamp kind="LIGHT_GREEN_BABY_3" size={56} peak intercourse />
    ));
    expect(
      screen.getByRole('img', {
        name: 'Jour Sommet · Timbre vert clair avec bébé, compte de trois, jour 3, rapport',
      })
    ).toHaveClass('stamp-peak');
    expect(container.querySelector('[data-t="P"]')).not.toBeNull();
    expect(container.querySelector('[data-t="I"]')).not.toBeNull();
    expect(container.querySelector('.stamp-count')).toHaveAttribute('data-t', '3');
  });

  it('is hidden from screen readers when it is decorative', () => {
    renderWithApp(() => <Stamp kind="RED" size={24} decorative />);
    expect(screen.queryByRole('img')).toBeNull();
  });
});
