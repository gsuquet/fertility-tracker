import { For, Show, createSignal } from 'solid-js';
import { groupObservationsIntoCycles } from '../../domain/cycleBoundaryDetector';
import { buildDemoObservations } from '../../domain/demoData';
import { reprocessObservations } from '../../domain/storedObservations';
import { addDays, getTodayStr } from '../../utils/dateUtils';
import { useApp } from '../app/context';
import { LogMessage } from '../app/LogBanner';
import { UpdateMessage } from '../app/TopBanner';
import { ICON_NAMES, Icon } from '../components/Icon';
import { Stamp } from '../components/Stamp';
import type { StampKind } from '../components/stamp';
import { dayView } from '../model/day';
import { UPDATE_STATES, UpdateStatus } from '../settings/devicePages';
import { Choices, Group, Row, Toggle } from '../settings/rows';
import { CycleRing } from '../today/CycleRing';
import { DayCard } from '../today/DayCard';
import '../app/shell.css';
import '../settings/settings.css';
import '../today/today.css';
import './gallery.css';

const KINDS: StampKind[] = [
  'RED',
  'DARK_GREEN',
  'WHITE_BABY',
  'LIGHT_GREEN_BABY_1',
  'LIGHT_GREEN_BABY_2',
  'LIGHT_GREEN_BABY_3',
  'YELLOW',
  'empty',
  'none',
];
const PHASES = [
  'none',
  'nocode',
  'bleed',
  'peak',
  'peakOpen',
  'fertile',
  'count',
  'yellow',
  'post',
  'dry',
];

/** Every part of the interface on one page, in both themes. Development only: `/#gallery`. */
export function Gallery() {
  const { theme } = useApp();
  const today = getTodayStr();
  const observations = reprocessObservations(buildDemoObservations(today));
  const cycles = groupObservationsIntoCycles(observations);
  const latest = dayView(observations, cycles, today).cycle;
  const peaks = observations.filter(o => o.isPeakDay).map(o => o.date);
  const days = [today, addDays(today, -1), ...peaks.slice(-1)];
  const nothing = () => undefined;
  const [on, setOn] = createSignal(true);
  const [choice, setChoice] = createSignal('a');
  return (
    <main class="gallery">
      <header class="gallery-head">
        <h1>Component gallery</h1>
        <button
          type="button"
          class="button-secondary"
          onClick={() => theme.choose(theme.effective() === 'dark' ? 'light' : 'dark')}
        >
          Switch theme
        </button>
      </header>

      <section>
        <h2>Stamps</h2>
        <For each={[22, 32, 48]}>
          {size => (
            <div class="gallery-row">
              <For each={KINDS}>{kind => <Stamp kind={kind} size={size} />}</For>
              <Stamp kind="WHITE_BABY" size={size} peak />
              <Stamp kind="WHITE_BABY" size={size} peak="open" />
              <Stamp kind="DARK_GREEN" size={size} intercourse />
            </div>
          )}
        </For>
      </section>

      <section>
        <h2>Buttons</h2>
        <div class="gallery-row">
          <button type="button" class="button-primary">
            Primary
          </button>
          <button type="button" class="button-secondary">
            Secondary
          </button>
          <button type="button" class="button-danger">
            Danger
          </button>
          <button type="button" class="text-button">
            Text
          </button>
          <button type="button" class="icon-button" aria-label="Icon">
            <Icon name="gear" />
          </button>
          <button type="button" class="button-primary" disabled>
            Disabled
          </button>
        </div>
      </section>

      <section>
        <h2>Icons</h2>
        <div class="gallery-row">
          <For each={ICON_NAMES}>
            {name => (
              <span class="gallery-icon" title={name}>
                <Icon name={name} />
              </span>
            )}
          </For>
        </div>
      </section>

      <section>
        <h2>Status chips</h2>
        <div class="gallery-row">
          <For each={PHASES}>
            {phase => (
              <span class="chip-status chip-phase" data-phase={phase}>
                {phase}
              </span>
            )}
          </For>
        </div>
      </section>

      <section>
        <h2>Notices</h2>
        <div class="card notice" role="note">
          <p>A note with its actions.</p>
          <div class="notice-actions">
            <button type="button" class="button-primary">
              Action
            </button>
          </div>
        </div>
        <div class="card notice" role="alert">
          <p>An alert.</p>
        </div>
      </section>

      <section>
        <h2>Update banner</h2>
        <UpdateMessage onReload={nothing} onClose={nothing} />
      </section>

      <section>
        <h2>Log banner</h2>
        <LogMessage onLog={nothing} onClose={nothing} />
      </section>

      <section>
        <h2>Update card in About</h2>
        <div class="gallery-grid">
          <For each={UPDATE_STATES}>
            {state => (
              <figure class="gallery-state">
                <figcaption>{state}</figcaption>
                <div class="card about-app">
                  <UpdateStatus
                    state={state}
                    onCheck={nothing}
                    onReload={nothing}
                    onBackUp={nothing}
                  />
                </div>
              </figure>
            )}
          </For>
        </div>
      </section>

      <section>
        <h2>Settings controls</h2>
        <Group title="Group" note="A note under the group.">
          <Row icon="down" label="Row" value="Value" onClick={nothing} />
          <Row icon="up" label="Row with a hint" hint="The hint" onClick={nothing} />
        </Group>
        <div class="card settings-panel">
          <Toggle label="Toggle" hint="Its hint" checked={on()} onChange={setOn} />
        </div>
        <Choices
          name="gallery"
          label="Choices"
          options={[
            { value: 'a', label: 'First' },
            { value: 'b', label: 'Second', hint: 'With a hint' },
          ]}
          value={choice()}
          onChange={setChoice}
        />
      </section>

      <section>
        <h2>Day cards</h2>
        <For each={days}>{date => <DayCard day={dayView(observations, cycles, date)} />}</For>
      </section>

      <section>
        <h2>Cycle ring</h2>
        <div class="card ring-card">
          <Show when={latest}>{cycle => <CycleRing cycle={cycle()} />}</Show>
        </div>
      </section>
    </main>
  );
}
