import { createSignal, onSettled } from 'solid-js';
import { inOrder, parseDates, parseSightings, suggestCode } from '../../domain/sightings';
import type { DaySightings, Sighting, SightingsByDate } from '../../domain/sightings';
import type { ObservationInput } from '../../types/crms';
import { readStorage, writeStorage } from '../../utils/storage';
import { STORAGE_LEFT_EMPTY_KEY, STORAGE_SIGHTINGS_KEY } from '../../utils/storageKeys';
import type { CycleData } from './cycleData';

export type Sightings = ReturnType<typeof createSightings>;

/** Saves the code of a day, which settles its sightings. Returns the undo of both. */
export function saveSettled(
  data: CycleData,
  sightings: Sightings,
  input: ObservationInput & { date: string }
) {
  const unsave = data.saveObservation(input);
  const unsettle = sightings.settle(input.date);
  return () => {
    unsave();
    unsettle();
  };
}

/** What was seen in the day, and the days left empty. Both stay on this device: no sync, no backup. */
export function createSightings() {
  let current = parseSightings(readStorage(STORAGE_SIGHTINGS_KEY));
  let left = parseDates(readStorage(STORAGE_LEFT_EMPTY_KEY));
  const [days, setDays] = createSignal(current);
  const [leftEmpty, setLeftEmpty] = createSignal(left);

  /** False when the browser refused the write: the sightings then stay only in this page. */
  const save = (next: SightingsByDate): boolean => {
    current = next;
    setDays(next);
    return writeStorage(STORAGE_SIGHTINGS_KEY, JSON.stringify(next));
  };
  const saveLeft = (next: string[]) => {
    left = next;
    setLeftEmpty(next);
    writeStorage(STORAGE_LEFT_EMPTY_KEY, JSON.stringify(next));
  };
  const setDay = (date: string, day: DaySightings | undefined): boolean => {
    const { [date]: _, ...others } = current;
    return save(day?.seen.length ? { ...others, [date]: day } : others);
  };
  const seenOn = (date: string) => current[date]?.seen ?? [];

  onSettled(() => {
    // Another tab changed them: this tab must not write its old list over the new one
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_SIGHTINGS_KEY) {
        current = parseSightings(event.newValue);
        setDays(current);
      } else if (event.key === STORAGE_LEFT_EMPTY_KEY) {
        left = parseDates(event.newValue);
        setLeftEmpty(left);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  });

  return {
    leftEmpty,
    dates: () => Object.keys(days()),
    /** The sightings of a day, in the order of the day. */
    on: (date: string) => inOrder(days()[date]?.seen ?? []),
    kept: (date: string) => days()[date]?.kept,
    /** Adds a sighting, or changes the one with this id. False when it could not be stored. */
    put(date: string, sighting: Omit<Sighting, 'id'>, id: number | null): boolean {
      const seen = seenOn(date);
      const next = { ...sighting, id: id ?? Math.max(0, ...seen.map(s => s.id)) + 1 };
      return setDay(date, { ...current[date], seen: [...seen.filter(s => s.id !== id), next] });
    },
    remove(date: string, id: number) {
      const before = current[date];
      setDay(date, { ...before, seen: seenOn(date).filter(s => s.id !== id) });
      return () => void setDay(date, before);
    },
    /** The code of the day is decided: the app asks again only when a sighting changes it. */
    settle(date: string) {
      const before = current[date];
      const kept = suggestCode(inOrder(seenOn(date)))?.code;
      if (before) setDay(date, { ...before, kept });
      return () => {
        const now = current[date];
        if (now) setDay(date, { ...now, kept: before?.kept });
      };
    },
    /** The app does not ask about these days again. */
    leave(dates: string[]) {
      const added = dates.filter(date => !left.includes(date));
      saveLeft([...left, ...added]);
      return () => saveLeft(left.filter(date => !added.includes(date)));
    },
    clear() {
      const [before, beforeLeft] = [current, left];
      save({});
      saveLeft([]);
      return () => {
        save(before);
        saveLeft(beforeLeft);
      };
    },
  };
}
