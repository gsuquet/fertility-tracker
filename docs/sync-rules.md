# Sync rules

This page gives the rules of the sync: the canonical day, the clocks, the merge, the Peak Day rule, the conflicts and one sync of a device.

**Source folder:** [src/domain/sync/](../src/domain/sync/)

The engine has no network code and no storage code. A vault store adapter reads and writes the vault content. The Sync client gives the vault store of the relay.

## Files

| File              | Content                                                                            |
| ----------------- | ---------------------------------------------------------------------------------- |
| `canonical.ts`    | `SyncDay`, `toSyncDay()`, `sameDay()`                                              |
| `clock.ts`        | `Clock`, `zeroClock()`, `compareClocks()`, `nextClock()`, `receiveClock()`         |
| `vaultContent.ts` | `VaultDay`, `parseVaultDays()`, `serializeVaultDays()`, `toObservationInputs()`    |
| `localChanges.ts` | `stampLocalChanges()`, `firstSyncDays()`                                           |
| `cycles.ts`       | `cycleOfDates()`: the cycle of each date, from `groupObservationsIntoCycles()`     |
| `merge.ts`        | `mergeDays()`, `SyncConflict`, `addConflicts()`                                    |
| `engine.ts`       | `SyncState`, `VaultStore`, `newSyncState()`, `syncOnce()`, `keepEditsDuringSync()` |
| `syncStorage.ts`  | The text of the sync state and of the conflict list in the browser storage         |

## Canonical form of a day

`toSyncDay(observation)` keeps only the fields that sync. The other fields stay on the device. `isManualPeak` is not in a `SyncDay`, because it has its own clock.

| Field                                                | Canonical form                                        |
| ---------------------------------------------------- | ----------------------------------------------------- |
| `modifiers`, `symptoms`                              | Sorted, without duplicates. An empty array is absent. |
| `intercourse`                                        | `true` stays. `false` is absent.                      |
| `isCycleStart`                                       | `true` and `false` stay. Absent stays absent.         |
| `notes`                                              | An empty text is absent.                              |
| `bleeding`, `stretch`, `frequency`                   | The code stays. A missing code is absent.             |
| `id`, `cycleDay`, `stamp`, `codeString`, `isPeakDay` | Absent. Each device calculates them again.            |

- `sameDay(a, b)` compares two canonical days. `null` is a deleted day or a missing day. Two `null` values are the same.
- A day whose `id` starts with `demo_` is not a day of the vault. `stampLocalChanges()` and `firstSyncDays()` ignore it.

## Clocks

A clock is a hybrid logical clock: `time` in milliseconds, a `counter` and the `member` id.

| Function                  | Result                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `zeroClock(member)`       | Time 0 and counter 0. A day of a first sync gets it.                                    |
| `compareClocks(a, b)`     | Compares the time, then the counter, then the member id. A missing clock is the lowest. |
| `nextClock(last, now)`    | A clock that is later than `last` and has a time of at least `now`.                     |
| `receiveClock(last, all)` | The latest of `last` and all the clocks in `all`, with the member of `last`.            |

When `now` is the same as the time of `last`, or earlier, `nextClock()` keeps the time of `last` and adds 1 to the counter. Else, it uses `now` and counter 0.

## Vault content

The vault content is a JSON array of `VaultDay` objects, one for each date, sorted by date:

| Field   | Content                                                                        |
| ------- | ------------------------------------------------------------------------------ |
| `date`  | `YYYY-MM-DD`                                                                   |
| `day`   | The canonical day without `date`, or `null` for a deleted day (a tombstone)    |
| `clock` | The clock of the last change of `day`                                          |
| `peak`  | Optional. `{ "value": true or false, "clock": clock }` for the manual Peak Day |

- `parseVaultDays(value)` gives the days, or `null` when one item is not valid. Each code must be in its code list, each date must be valid and the dates must be different. The time and the counter of a clock are whole numbers of 0 or more. Its member id has 1 to 64 characters.
- `serializeVaultDays(days)` gives the JSON text with the days sorted by date and the fields in a fixed sequence. Two equal contents give the same text.
- `toObservationInputs(days)` gives one observation input for each day that is not deleted. `isManualPeak` is `true` only when the `peak` value is `true`.

## Local changes

`stampLocalChanges(observations, previous, last, now)` compares the observations with the days of the previous comparison. It gives the new days and the last clock.

| Condition                                    | Result                                        |
| -------------------------------------------- | --------------------------------------------- |
| The canonical day is the same as before      | The day keeps its clock.                      |
| The canonical day changed, or the day is new | The day gets a new clock from `nextClock()`.  |
| The date is gone from the observations       | The day becomes a tombstone with a new clock. |
| The date was a tombstone and is still gone   | The tombstone keeps its clock.                |

The manual Peak Day of each date has its own comparison:

| Condition                                                                             | Result                                                       |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| The date gains the manual Peak Day                                                    | The `peak` value becomes `true` with a new clock.            |
| The date loses it, and a different date of the same cycle gains it in this comparison | The `peak` value becomes `false`. The clock does not change. |
| The date loses it in a different way                                                  | The `peak` value becomes `false` with a new clock.           |
| **Else**                                                                              | The `peak` does not change.                                  |

A deleted day loses its manual Peak Day. `firstSyncDays(observations, member)` gives all the days and all the manual Peak Days with `zeroClock(member)`.

## Merge

`mergeDays(local, base, remote)` merges each date. `base` is the vault content of the last merge, or `null` before the first merge. The comparison uses only the canonical day, not the clock. A side without an entry for a date never saw that date, so it counts as unchanged. Thus, an empty or a new vault deletes no day.

| Condition                                               | Result                                                         |
| ------------------------------------------------------- | -------------------------------------------------------------- |
| Local and remote are the same as the base               | The entry with the later clock stays. No change.               |
| Only local is different from the base                   | The local entry stays.                                         |
| Only remote is different from the base                  | The remote entry replaces the local entry.                     |
| Local and remote are different from the base, and equal | The entry with the later clock stays. No conflict.             |
| **Else**                                                | The later clock wins. The other version goes to the conflicts. |

- A local clock with time 0 loses to the remote clock. Thus, on a first sync, the vault wins on each date, also over the zero clock of a different member.
- When the base is `null`, a local day with time 0 that is different from the remote entry always loses, also to a tombstone. It goes to the conflicts, and a lost day counts as a deleted day.
- The `peak` of each date merges by its own clock: the later clock wins, with the same rule for time 0. When the two clocks are equal, `false` wins.
- After the merge, a cycle with two or more manual Peak Days keeps the one with the later `peak` clock. When the clocks are equal, the later date stays. The other dates get the `peak` value `false`, with their clock.
- The cycles come from the days that are not deleted, with the rule of `groupObservationsIntoCycles()`: `startsNewCycle()` tells where a cycle starts.
- The result gives the merged days, the conflicts, the dates that changed on the device and the dates that the merge deletes on the device.

A conflict (`SyncConflict`) has the date, the losing day or `null` for a losing deletion, and its clock. `addConflicts(list, added)` keeps one conflict for each date: the new one replaces the old one. The list is sorted by date.

## Sync

`syncOnce(input)` does one sync with a vault store. A vault store has two functions:

| Function            | Result                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read(known)`       | The vault days and their ETag, or `null` when the vault has no content. When the vault still has the ETag of `known`, the store can give `known` again, as the HTTP answer `304` tells. |
| `write(days, etag)` | The new ETag. `null` when the vault changed after the read, as the HTTP answer `412` tells.                                                                                             |

The sync state (`SyncState`) has the member id, the last clock, the days of the last comparison (`local`), the base, and the ETag of the vault that has the days of the base when the device knows it.

When the local days are the days of the base, the first read of a sync gives the base and its ETag as `known`. A device without a change thus reads an unchanged vault without its text. A device with a change reads the vault in full, because the write needs it. After a `412`, the next read gets the vault again. The vault store of the device (`vaultStoreOf()`) reads the vault only for a write after a `304`, and gives `null` when the vault has a different ETag then.

| Condition                          | Result                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| The merge deletes more than 7 days | The engine calls `confirmDeletions(dates)`. A `false` answer gives the status `cancelled` and no write. |
| **Else**                           | Normal sync                                                                                             |

In a normal sync:

1. The engine gets a state that has the local changes. `runSync()` makes it with `stampLocalChanges()` before the sync, so that a change saved just before the sync has its clock, also after a relay error.
2. It reads the vault and merges.
3. When the merged days are different from the vault days, it writes them with the ETag of the read. Else, it does not write. `sameVaultDays()` compares the two lists as their texts of `serializeVaultDays()` would compare.
4. When the write gives `null`, it reads, merges and writes again. After 5 attempts, the status is `busy`.
5. The status is `synced`. The result gives the new state, the observation inputs, the conflicts, `changedDates` and `displacedPeaks`.

`changedDates` has the dates where the merge changes the day or the manual Peak Day on the device. The engine does not write to the browser storage. The application saves the observations first. It saves the new state only after that save succeeds.

Only one sync runs at a time. The observations can change while the engine waits for the vault store. The write to the vault is final, so the application always keeps the result. `keepEditsDuringSync(result, sent, current)` gives the observations and the conflicts to save:

- Each date that changed between `sent` and `current` keeps its current version, also a deleted day. The next sync stamps it as a local change.
- When the merge also changed that date on the device, the merged version goes to the conflicts.
- The other dates come from the result.
- `displacedPeaks` has the dates where this merge cleared a manual Peak Day, of this device or of another one, because it lost to another one of its cycle. Such a Peak Day comes back when the cycle has none after the changes of the user, for example after an Undo that splits the cycle again. The next sync gives it a new clock, so it wins over a change of that Peak Day that another device synced in between.

The application then saves these observations, then the state of the result, and adds the conflicts with `addConflicts()`.

A sync can run between a change and its Undo. `undoChange(before, after, current)` compares each date of `current` with the list that the change made:

- A day that did not change since goes back to its version before the change. A day that another device wrote with the same content counts as a day that did not change.
- A new day of the change that got the manual Peak Day since stays.
- A day that changed since, also a new or a deleted day, stays as it is.
- The manual Peak Day has its own comparison. One that came since wins in its cycle, then one that is still there. One from before the change comes back in a cycle without another one, also when a sync cleared it: the list does not tell if the rule of one Peak Day in each cycle did it or a person. A Peak Day of another device that lost to the change in the merge does not come back, because this device never had it.

`newSyncState(member, observations)` gives the state of a device that joins a vault. Its days come from `firstSyncDays()`, and it has no base.

## Sync of a device

`runSync(input)` in [src/sync/syncRunner.ts](../src/sync/syncRunner.ts) does one sync of a device, from the check of its list to the saved state. It is the only caller of the engine. The observation store saves the observations, and `runSync()` saves the rest.

| Condition                                                                      | Report                                                                                    |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| The device has no record                                                       | `off`                                                                                     |
| The device is a reader                                                         | `read`. The vault days go to the shared chart, and the observations of the device stay.   |
| The last save failed, the data is not readable or another tab saved other days | `skipped` with the reason. The sync does not call the relay.                              |
| The user refuses the deletions                                                 | `cancelled`                                                                               |
| The vault changes at each attempt                                              | `busy`                                                                                    |
| The relay or the vault gives an error                                          | `error`                                                                                   |
| The browser refuses a write, also an encrypted write of the app lock           | `notSaved`                                                                                |
| **Else**                                                                       | `synced`, with the number of days that changed on the device and the number of conflicts. |

- After `cancelled`, `busy` and `error`, the state keeps the clocks of the local changes.
- Another tab saved other days when a user day or a manual Peak Day is different, or when the stored list has records that this version cannot read. The format of the stored text does not count.
- With the app lock, `runSync()` waits for the encrypted writes. A write that fails gives `notSaved`.
- `conflicts` counts each date with a new conflict, also when it replaces an older conflict on that date.
- The sync store keeps the reason of a sync that did not finish (`held()`), and the Devices page shows it until a sync finishes.
- When the browser refuses the new state, `runSync()` deletes the old one. An old state would make the days of the vault look like local changes.
- A list without its mark comes from a version without the sync. The stored state goes, and the vault wins on each date at the next sync, which is a first sync. That sync gives the list its mark, so its new state stays.
- At a damaged load, or without the observations key, `loadStoredState()` deletes the stored state, with the same effect.

## Join and leave a synced chart

**Source file:** [src/ui/state/sharedChart.ts](../src/ui/state/sharedChart.ts)

`createSharedChart()` has each way into a synced chart and each way out of it. The pages only ask and show. Each way changes the record in the sync lock, so no sync runs at the same time.

| Way in                          | Function    |
| ------------------------------- | ----------- |
| **Turn on sync**                | `turnOn()`  |
| **Recover with a code**         | `recover()` |
| An invitation of another device | `join()`    |

Each way in does these steps:

1. When the key store has a record, for example from another tab, it gives that record with `already` as `true`, and changes nothing. The invitation then tells that the device already syncs.
2. It removes the demo days. When the browser refuses this write, the device does not join.
3. It makes or reads the chart and saves the record.
4. After the lock, it starts a sync.

When step 3 fails, the demo days are already gone. A recovery saves the record before it makes the new recovery code. Thus, when only the new code fails, the device is in the chart.

| Way out                                               | Function             | The chart on the relay                   |
| ----------------------------------------------------- | -------------------- | ---------------------------------------- |
| **Turn off sync on this device**                      | `turnOff()`          | It stays, and still lists this device.   |
| **Delete the synced chart from the server**           | `deleteFromServer()` | It is deleted for all the devices.       |
| **Delete all data** or a replace, on this device only | `leave()`            | It stays, and does not list this device. |

Each way out deletes the record, the sync state, the conflicts, the shared chart of a reader and the time of the last sync. The observations of the device stay. After a failure, the record and these values stay.

## Delete or replace all the days on a synced device

**Source files:** [src/ui/settings/scopeDialog.tsx](../src/ui/settings/scopeDialog.tsx), [src/ui/state/sharedChart.ts](../src/ui/state/sharedChart.ts)

On an owner device in a vault, three actions can delete days on all the devices: **Delete all data**, **Replace my chart** with a backup file, and **Restore** of an automatic copy. Each one gives two actions. A reader device and a device without a record get one action, because their days do not go to a vault. `isShared()` reads the key store before each question, and again after a question with one action, because another tab can turn on the sync.

| Action                         | Result                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Delete on this device only** | `leave()` syncs, then removes the device from the vault with `leaveVault()`. Then the application deletes the days of this device. The vault keeps its days.        |
| **Delete on all devices**      | The application deletes the days of this device. The next sync deletes them in the vault. Each other owner device asks its user before it deletes more than 7 days. |

`leave()` goes on or stops, as this table gives:

| Condition                                                                             | Result                                                                                              |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| The device has no record                                                              | The application deletes the days.                                                                   |
| The sync finishes, and the vault has the days of the device                           | The device leaves. Then the application deletes the days.                                           |
| The device is already out of the vault, and the last known vault content has its days | The device forgets the vault. Then the application deletes the days.                                |
| The device is already out of the vault, and it has other days                         | The device forgets the vault, and no day is deleted. The dialog tells that some days are only here. |
| Another tab saves a day while the device leaves                                       | The device leaves, and no day is deleted. The dialog tells that some days are only here.            |
| **Else**                                                                              | The device stays in the vault, and no day is deleted. The dialog gives the cause.                   |

- **Delete on all devices** needs the vault content of an earlier sync, which is the base in the sync state. Without it, the next sync is a first sync, and the days of the vault come back. Thus, `prepareDelete()` syncs first. When that sync does not finish, no day is deleted.
- A `401` with the error `access` comes from Cloudflare Access, not from the vault. It does not tell that the device is out.
- The device that leaves makes no new recovery code, because it knows each key that it writes.
- **Undo** after **Delete on this device only** puts the days back on this device. It does not turn the sync on.
- The same rules apply to a replace. The application then puts the days of the file or of the copy in place of the deleted days.
- After a failed save, or with records that this version cannot read, the device cannot sync. Thus, both actions stop, and the dialog tells what to do first.
- **Add to my chart** deletes no day, so it does not ask. A chart without days does not ask either.

## Stored state

`syncStorage.ts` gives the text of the sync state and of the conflict list.

- `serializeSyncState()` and `parseSyncState()` write and read the member, the clock, the local days, the base and its ETag. The days use `serializeVaultDays()` and `parseVaultDays()`. A state without an ETag has no `etag` field. `parseSyncState()` drops an ETag without a base. An earlier version ignores the field, and a missing ETag only gives a full read of the vault.
- `sameSyncState()` tells when two states give the same text. When a sync gives the stored state again, `runSync()` does not write it.
- `parseSyncState()` gives `null` when the text is missing, or when a field is not valid. It also gives `null` when the member of the clock is not the member of the state.
- `serializeConflicts()` and `parseConflicts()` use the same form as the vault days. `parseConflicts()` gives an empty list for a text that is missing or not valid.
