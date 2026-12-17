import pkg from '../../../package.json';
import { getAppVersion, getBuildDate } from '../appVersion';

describe('appVersion', () => {
  it('returns the package.json version and an ISO build date', () => {
    expect(getAppVersion()).toBe(pkg.version);
    expect(new Date(getBuildDate()).toISOString()).toBe(getBuildDate());
  });
});
