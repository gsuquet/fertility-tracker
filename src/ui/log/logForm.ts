import { createMemo, createSignal } from 'solid-js';
import type { NumberedCycle } from '../../domain/cycleDays';
import { formatCodeString, parseCodeString } from '../../domain/codeParser';
import type { PickedFields } from '../../domain/missedDays';
import type { CodeFields, ObservationFields } from '../../domain/observationForm';
import {
  bleedingQuestion,
  codeFieldsOf,
  copyableCode,
  fieldsFromObservation,
  hasFieldChanges,
  needsCycleStartChoice,
} from '../../domain/observationForm';
import { calculateStamp, hasObservationCode, needsStretch } from '../../domain/stampCalculator';
import { toObservation } from '../../domain/storedObservations';
import type {
  BleedingCode,
  FrequencyCode,
  MucusModifier,
  MucusStretch,
  Observation,
  SymptomCode,
} from '../../types/crms';
import { addDays } from '../../utils/dateUtils';
import { chartWith } from '../model/day';
import type { CycleData } from '../state/cycleData';
import { saveSettled } from '../state/sightings';
import type { Sightings } from '../state/sightings';

const toggle = <T>(items: T[], item: T) =>
  items.includes(item) ? items.filter(i => i !== item) : [...items, item];

const sameValues = <T extends object>(a: T, b: T) =>
  (Object.keys({ ...a, ...b }) as (keyof T)[]).every(key => a[key] === b[key]);

const squash = (code: string) => code.toUpperCase().replace(/\s+/g, '');

export interface QuickPick {
  code: string;
  fields: CodeFields;
  /** null for yesterday, otherwise how many days have this code. */
  count: number | null;
}

export type LogForm = ReturnType<typeof createLogForm>;

/**
 * The form of one day. The typed code and the chips write the same fields. The preview shows the
 * day as it will be saved, with the other days of the cycle.
 */
export function createLogForm(date: () => string, data: CycleData, sightings: Sightings) {
  // A sync makes new objects for the same days: only another content starts the form again
  const saved = createMemo(() => data.observations().find(o => o.date === date()), {
    equals: (a, b) => a?.id === b?.id && !hasFieldChanges(fieldsFromObservation(a), b),
  });
  const [fields, setFields] = createSignal<ObservationFields>(() => fieldsFromObservation(saved()));
  const [text, setText] = createSignal(() => saved()?.codeString ?? '');
  const code = createMemo(() => formatCodeString(fields()));

  const updateCode = (patch: Partial<ObservationFields>) => {
    const next = { ...fields(), ...patch };
    setFields(next);
    setText(formatCodeString(next));
  };
  const update = (patch: Partial<ObservationFields>) => setFields(prev => ({ ...prev, ...patch }));

  const input = () => ({ ...fields(), id: saved()?.id, date: date(), codeString: code() });

  // The chart is slow to make: a new note, or another code for a tile, does not make it again
  const charted = createMemo(() => ({ ...input(), notes: '' }), { equals: sameValues });
  const shown = createMemo(() => chartWith(data.observations(), charted()));
  const preview = createMemo(() => shown()(date()));

  const marks = createMemo(
    () => {
      const { isManualPeak, isCycleStart } = fields();
      return { isManualPeak, isCycleStart, id: saved()?.id, date: date() };
    },
    { equals: sameValues }
  );
  const bleeding = createMemo(() => fields().bleeding);
  const question = createMemo(() =>
    bleedingQuestion({ date: date(), bleeding: bleeding() }, data.observations())
  );

  const picks = createMemo(() => {
    const out: QuickPick[] = [];
    const add = (code: string | null, fields: CodeFields, count: number | null) => {
      if (code && !out.some(p => p.code === code)) out.push({ code, fields, count });
    };
    const yesterday = data.observations().find(o => o.date === addDays(date(), -1));
    if (yesterday) add(copyableCode(yesterday), codeFieldsOf(yesterday), null);
    const counts = new Map<string, { n: number; fields: CodeFields }>();
    for (const obs of data.observations()) {
      const key = copyableCode(obs);
      if (!key) continue;
      const entry = counts.get(key) ?? { n: 0, fields: codeFieldsOf(obs) };
      entry.n += 1;
      counts.set(key, entry);
    }
    for (const [key, entry] of [...counts].sort((a, b) => b[1].n - a[1].n)) {
      if (out.length >= 5) break;
      add(key, entry.fields, entry.n);
    }
    return out;
  });

  return {
    date,
    saved,
    fields,
    text,
    code,
    preview,
    /** Another day of the chart, with the day of the form in it. */
    dayOn: (other: string) => shown()(other),
    /** The stamp of the day with another code. */
    kindWith: (pick: PickedFields) =>
      chartWith(data.observations(), { ...marks(), ...pick })(date()).kind,
    picks,
    stampOf: (pick: CodeFields) => calculateStamp(pick.bleeding, pick.stretch, pick.modifiers),
    dirty: () => hasFieldChanges(fields(), saved()),
    /** The typed code, when it reads as another code. */
    readAs: () => (text().trim() && squash(text()) !== squash(code()) ? code() : null),
    /** The typed parts that the form cannot read. */
    unread: () => parseCodeString(text()).unread,
    bleedingQuestion: question,
    /** The day shows as bleeding that is not the period. */
    isUnusual: () => (preview().cycle as NumberedCycle).unusual.has(date()),
    /** The day and the three days after it. A day without a code shows as a dry day. */
    withDaysAfter: () => {
      const dates = [0, 1, 2, 3].map(n => addDays(date(), n));
      const coded = data.observations().filter(hasObservationCode);
      const dry = dates
        .filter(d => !coded.some(o => o.date === d))
        .map(d => toObservation({ date: d, stretch: '0' }));
      return dates.map(chartWith([...coded, ...dry], input()));
    },
    missingCycleStart: () => needsCycleStartChoice(fields(), date(), data.observations()),
    /** The appearance is there, but not the stretch or the feel. */
    missingStretch: () => needsStretch(fields()),
    type(value: string) {
      const { unread: _, ...parsed } = parseCodeString(value);
      setText(value);
      setFields(prev => ({ ...prev, ...parsed }));
    },
    pick: (pick: Partial<CodeFields>) => updateCode({ ...pick }),
    bleeding: (value: BleedingCode) =>
      updateCode({ bleeding: fields().bleeding === value ? undefined : value }),
    stretch: (value: MucusStretch) =>
      updateCode({ stretch: fields().stretch === value ? undefined : value }),
    frequency: (value: FrequencyCode) =>
      updateCode({ frequency: fields().frequency === value ? undefined : value }),
    modifier: (value: MucusModifier) =>
      updateCode({ modifiers: toggle(fields().modifiers, value) }),
    symptom: (value: SymptomCode) => updateCode({ symptoms: toggle(fields().symptoms, value) }),
    intercourse: () => updateCode({ intercourse: !fields().intercourse }),
    peak: () => update({ isManualPeak: !fields().isManualPeak }),
    cycleStart: (isCycleStart: boolean | undefined) => update({ isCycleStart }),
    notes: (notes: string) => update({ notes }),
    /** Saves the day and returns its undo. */
    save: () => saveSettled(data, sightings, input()),
    /** The day of the form, not saved. */
    draft: () => toObservation(input()),
    /** Puts a day in the form without saving it. */
    open(day: Observation) {
      setFields(fieldsFromObservation(day));
      setText(day.codeString);
    },
  };
}
