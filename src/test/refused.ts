import { expect } from 'vitest';

export const errorOf = async (response: Response) => ({
  status: response.status,
  ...((await response.json()) as { error?: string }),
});

/** Checks that the relay refused a request with this status and error. */
export const refused = async (
  response: Response | Promise<Response>,
  status: number,
  error: string
) => expect(await errorOf(await response)).toEqual({ status, error });
