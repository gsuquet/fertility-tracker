import { readVaultObject } from '../domain/vault/vaultObject';
import type { VaultHeader } from '../domain/vault/vaultObject';
import { VaultError } from '../sync/deviceVault';

/** The reason and the detail of the VaultError of a call. */
export const reasonOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof VaultError) return { reason: error.reason, ...error.detail };
    throw error;
  }
  throw new Error('No error');
};

/** The header of the vault that the relay has. */
export const vaultHeaderOf = (objects: Map<string, { value: string }>, vaultId: string) =>
  (readVaultObject(objects.get(`vaults/${vaultId}`)?.value as string) as { header: VaultHeader })
    .header;
