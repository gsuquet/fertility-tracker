import { fromBase64Url } from '../../domain/vault/bytes';
import { installFakePasskeys, removeFakePasskeys } from '../../test/fakePasskeys';
import { createPasskey, isPasskeySupported, passkeySecret } from '../passkey';

const hex = (buffer: ArrayBuffer) => Buffer.from(buffer).toString('hex');

describe('passkey', () => {
  afterEach(() => removeFakePasskeys());

  it('tells whether the device can check the person', async () => {
    expect(await isPasskeySupported()).toBe(false);
    installFakePasskeys();
    expect(await isPasskeySupported()).toBe(true);
    installFakePasskeys({ supported: false });
    expect(await isPasskeySupported()).toBe(false);
    vi.stubGlobal('PublicKeyCredential', {
      isUserVerifyingPlatformAuthenticatorAvailable: async () => {
        throw new Error('blocked');
      },
    });
    expect(await isPasskeySupported()).toBe(false);
  });

  it('makes a passkey whose secret comes back at each sign-in', async () => {
    const { create } = installFakePasskeys();
    const made = await createPasskey('Fertility tracker');
    expect(made).not.toBeNull();
    expect(fromBase64Url(made?.salt)).toHaveLength(32);
    const options = create.mock.calls[0]?.[0].publicKey;
    expect(options?.authenticatorSelection?.userVerification).toBe('required');
    expect(options?.rp.name).toBe('Fertility tracker');
    const again = await passkeySecret(made?.id as string, made?.salt as string);
    expect(hex(again as ArrayBuffer)).toBe(hex(made?.secret as ArrayBuffer));
  });

  it('signs in for the secret when the device gives it only at a sign-in', async () => {
    const { get } = installFakePasskeys({ prfAtCreate: 'enabled', asView: true });
    const made = await createPasskey('Fertility tracker');
    expect(get).toHaveBeenCalledOnce();
    expect(made?.secret.byteLength).toBe(32);
    installFakePasskeys({ prfAtCreate: 'enabled', noSecretAtGet: true });
    expect(await createPasskey('Fertility tracker')).toBeNull();
  });

  it('gives null without PRF, without a credential, or after a cancel', async () => {
    installFakePasskeys({ prfAtCreate: 'none' });
    expect(await createPasskey('Fertility tracker')).toBeNull();
    installFakePasskeys({ refuse: true });
    expect(await createPasskey('Fertility tracker')).toBeNull();
    expect(await passkeySecret('AQID', 'AAAA')).toBeNull();
    Object.defineProperty(navigator, 'credentials', {
      value: { create: async () => null, get: async () => null },
      configurable: true,
    });
    expect(await createPasskey('Fertility tracker')).toBeNull();
    expect(await passkeySecret('AQID', 'AAAA')).toBeNull();
  });
});
