import { createRoot, flush } from 'solid-js';
import { createVault, vaultStoreOf } from '../../../sync/deviceVault';
import type { DeviceRecord, KeyStore } from '../../../sync/keyStore';
import * as runner from '../../../sync/syncRunner';
import { joinMember } from '../../../test/joinMember';
import { createMemoryKeyStore, createRelayHarness } from '../../../test/relayHarness';
import {
  STORAGE_LAST_SYNC_AT_KEY,
  STORAGE_OBSERVATIONS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SYNC_STATE_KEY,
} from '../../../utils/storageKeys';
import { storeObservations } from '../../test/data';
import { createCycleData } from '../cycleData';
import { createSharedChart } from '../sharedChart';
import { createSync } from '../sync';

const mine = { id: 'mine', date: '2026-10-02', bleeding: 'H' as const };
const demo = { id: 'demo_1', date: '2026-10-01', bleeding: 'M' as const };
const SYNC_KEYS = [
  STORAGE_SYNC_STATE_KEY,
  STORAGE_SYNC_CONFLICTS_KEY,
  STORAGE_SHARED_CHART_KEY,
  STORAGE_SHARED_READ_KEY,
  STORAGE_LAST_SYNC_AT_KEY,
];

const setup = (keyStore: KeyStore = createMemoryKeyStore(), harness = createRelayHarness()) => {
  const { relay } = harness;
  return createRoot(dispose => {
    const data = createCycleData();
    const sync = createSync(data, async () => ({ relay, keyStore, runner }));
    return {
      ...harness,
      keyStore,
      data,
      sync,
      chart: createSharedChart(data, sync),
      dispose,
      kinds: () => {
        flush();
        return sync.activity().map(entry => entry.kind);
      },
      dates: () => {
        flush();
        return data.observations().map(o => o.date);
      },
    };
  });
};
/** A chart that another device of the user made, with its recovery code. */
const other = async () => {
  const harness = createRelayHarness();
  const keyStore = createMemoryKeyStore();
  const { recoveryCode } = await createVault(harness.relay, keyStore, 'Tablet');
  return { harness, keyStore, recoveryCode };
};
/** Each way into a chart, on a device that has no chart yet. */
const ways = {
  'turn on': async () => {
    const device = setup();
    return { ...device, enter: () => device.chart.turnOn('Phone') };
  },
  recover: async () => {
    const { harness, recoveryCode } = await other();
    const device = setup(undefined, harness);
    return { ...device, enter: () => device.chart.recover(recoveryCode, 'Phone') };
  },
  join: async () => {
    const { harness, keyStore } = await other();
    const device = setup(undefined, harness);
    const enter = () =>
      device.chart.join(async services => {
        const { record } = await joinMember(services.relay, keyStore, 'owner');
        await services.keyStore.save(record);
        return record;
      });
    return { ...device, enter };
  },
};

describe.each(Object.entries(ways))('the way into a chart: %s', (name, start) => {
  it('removes the demo days, saves the record and syncs', async () => {
    storeObservations([demo, mine]);
    const device = await start();
    const entry = await device.enter();
    expect(entry.already).toBe(false);
    expect(entry.code === undefined).toBe(name === 'join');
    expect(await device.chart.record()).toMatchObject({ memberId: entry.record.memberId });
    expect(device.dates()).toEqual([mine.date]);
    await device.sync.syncNow();
    const read = await vaultStoreOf(device.relay, device.keyStore, entry.record).read();
    expect(read?.days.map(day => day.date)).toEqual([mine.date]);
    expect(device.kinds().includes('joined')).toBe(name !== 'turn on');
    device.dispose();
  });

  it('keeps the record that another tab saved', async () => {
    storeObservations([demo, mine]);
    const device = await start();
    const { record } = await createVault(createRelayHarness().relay, device.keyStore, 'Phone');
    expect(await device.enter()).toEqual({ record, already: true });
    expect(await device.chart.record()).toEqual(record);
    expect(device.dates()).toHaveLength(2);
    expect(device.kinds()).not.toContain('joined');
    device.dispose();
  });

  it('does not enter when the browser refuses to remove the demo days', async () => {
    storeObservations([demo, mine]);
    const device = await start();
    const setItem = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (key === STORAGE_OBSERVATIONS_KEY) throw new Error('full');
      setItem(key, value);
    });
    await expect(device.enter()).rejects.toThrow('refused');
    vi.restoreAllMocks();
    expect(await device.chart.record()).toBeNull();
    expect(device.dates()).toHaveLength(2);
    device.dispose();
  });
});

describe('the ways out of a chart', () => {
  const entered = async () => {
    storeObservations([mine]);
    const device = setup();
    await device.chart.turnOn('Phone');
    await device.sync.syncNow();
    for (const key of SYNC_KEYS) if (!localStorage.getItem(key)) localStorage.setItem(key, '[]');
    return { ...device, record: (await device.keyStore.load()) as DeviceRecord };
  };

  it.each([
    ['turnOff', true],
    ['deleteFromServer', false],
    ['leave', true],
  ] as const)('%s forgets the chart, and keeps the days', async (way, stays) => {
    const device = await entered();
    await device.chart[way]();
    expect(await device.chart.record()).toBeNull();
    expect(SYNC_KEYS.filter(key => localStorage.getItem(key) !== null)).toEqual([]);
    expect(device.objects.has(`vaults/${device.record.vaultId}`)).toBe(stays);
    expect(device.dates()).toEqual([mine.date]);
    expect(device.kinds()[0]).toBe('left');
    device.dispose();
  });

  it('syncs before a delete on all devices when the first sync did not finish', async () => {
    const { harness, recoveryCode } = await other();
    const device = setup(undefined, harness);
    device.data.saveObservation(mine);
    flush();
    await device.chart.recover(recoveryCode, 'Phone');
    localStorage.removeItem(STORAGE_SYNC_STATE_KEY);
    device.failWhen(() => true);
    await device.sync.syncNow();
    // The state has the clocks of the local changes, but no content of the vault
    expect(localStorage.getItem(STORAGE_SYNC_STATE_KEY)).not.toBeNull();
    expect(await device.chart.prepareDelete()).toEqual({ failure: 'noConnection' });
    device.failWhen(null);
    expect(await device.chart.prepareDelete()).toBeNull();
    device.data.clearAllData();
    flush();
    await device.sync.syncNow();
    expect(device.dates()).toEqual([]);
    device.dispose();
  });

  it('enters and leaves only after the action that holds the lock', async () => {
    const device = setup();
    const hold = async (way: () => Promise<unknown>, during: () => Promise<void>) => {
      let release!: () => void;
      const held = device.sync.withSync(() => new Promise<void>(resolve => (release = resolve)));
      const done = way();
      await new Promise(resolve => setTimeout(resolve, 50));
      await during();
      release();
      await Promise.all([held, done]);
    };
    await hold(
      () => device.chart.turnOn('Phone'),
      async () => expect(await device.chart.record()).toBeNull()
    );
    expect(await device.chart.record()).not.toBeNull();
    await hold(device.chart.turnOff, async () =>
      expect(await device.chart.record()).not.toBeNull()
    );
    expect(await device.chart.record()).toBeNull();
    device.dispose();
  });

  it.each(['deleteFromServer', 'leave'] as const)('%s changes nothing offline', async way => {
    const device = await entered();
    device.failWhen(() => true);
    await device.chart[way]().catch(() => undefined);
    expect(await device.chart.record()).not.toBeNull();
    expect(localStorage.getItem(STORAGE_SYNC_STATE_KEY)).not.toBeNull();
    expect(device.kinds()).not.toContain('left');
    device.dispose();
  });
});
