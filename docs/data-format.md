# Data format

This page gives the format of the data that the application keeps in the browser and writes to a backup file. The types are in `src/types/crms.ts`.

## Browser storage

The application keeps all the data in `localStorage`. It sends no data to a server. The storage keys are in `src/utils/storageKeys.ts`.

- **Delete all data** removes the observations, the recovery copy, the automatic copies, the sightings and the list of the days left empty. The Undo of its toast keeps the days in memory only.
- On a device that syncs and can change the chart, **Delete all data** asks where to delete. Read [Delete or replace all the days on a synced device](sync-rules.md#delete-or-replace-all-the-days-on-a-synced-device).
- `fertility_care_observations_undo` is a copy of the observations that versions before 2.3.1 wrote before a restore or the demo. The application no longer reads it, and removes it at the next change of the observations.
- **Erase this device** removes each key of `storageKeys.ts`, the kept invitation in `sessionStorage` and the IndexedDB database `fertility-tracker-sync`.

## Sightings and days left empty

**Source files:** [src/domain/sightings.ts](../src/domain/sightings.ts), [src/domain/missedDays.ts](../src/domain/missedDays.ts)

These two keys stay on the device. The backup files and the sync do not contain them.

| Key                            | Content                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `fertility_tracker_sightings`  | `{ "<YYYY-MM-DD>": { "seen": [{ "id", "time", "bleeding", "stretch", "modifiers" }], "kept" } }`             |
| `fertility_tracker_left_empty` | A list of dates, `["<YYYY-MM-DD>"]`, that the application does not ask about again when it lists missed days |

- A sighting has a time in the format `HH:MM` and at least one code. It has no frequency. An entry that is not valid is left out.
- `kept` is the last suggested code that the person answered. The application asks again only when the sightings give another code.
- `suggestCode()` is the only place that makes a code from the sightings. The code goes to the observations only when the person saves it.

## App lock

**Source files:** [src/domain/appLock.ts](../src/domain/appLock.ts), [src/utils/storage.ts](../src/utils/storage.ts)

With the app lock, each key of `storageKeys.ts` is encrypted, except `fertility_care_lang`, `fertility_care_theme` and the lock record `fertility_tracker_lock`: the lock screen reads them.

| Item         | Rule                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| Storage key  | 32 random bytes, an AES-256-GCM key that the page imports as not extractable                               |
| Passcode key | PBKDF2-SHA256, 600,000 iterations, a salt of 16 random bytes, as for the encrypted backup file             |
| Lock record  | `{ "lock": 1, "iterations", "salt", "iv", "key", "after" }`: the storage key wrapped with the passcode key |
| Wrap data    | The additional data is `fertility-tracker-lock:1:<iterations>:<salt>`                                      |
| Stored value | `ftlock:1:<iv>.<ciphertext>` in base64url. The additional data is the name of the storage key.             |
| `after`      | `1`, `5` or `15`: the minutes without use after which the app locks                                        |

- A new passcode has at least 12 characters and 5 different ones. It is not a repeated pattern or a count up or down. A record with fewer than 600,000 iterations is not valid.
- After the unlock, the page keeps the values in memory and writes each change encrypted a moment later. Before that, `writeStorage()` makes sure that the encrypted value has room, and gives `false` when it does not.
- `flushStorage()` waits for the encrypted writes. It gives `false` when the last write of a key failed. `onStorageFailure()` tells each write that fails after `writeStorage()` gave `true`.
- To turn the lock on, the page writes the record first, then each value encrypted. An unlock encrypts a value that is still plain, so a turn-on that stops halfway ends at the next start.
- To turn the lock off, the page writes each value plain, then removes the record. When a value does not fit, the lock stays on.
- The page and the lock screen start again when another tab writes the lock record. The page decrypts the values that another tab writes. A page whose storage key is not the key of the current record writes nothing.
- The sync record in IndexedDB becomes `{ "sealed", "privateKey" }`. `sealed` has the format of a stored value, with `fertility-tracker-sync` as additional data. `privateKey` stays a `CryptoKey` that is not extractable. The other fields, with the access token and the vault id, are encrypted.
- After the lock encrypts a plain sync record, the next sync of an owner device replaces its access token. The old token can stay on the disk, but the relay refuses it. A reader cannot write the keyring, so it keeps its token.
- The page locks after the minutes of `after` without a touch, a key or a pointer move, open or in the background. Each tab counts its own time. The lock starts the page again. When a day in the form is not saved, `fertility_tracker_log_draft` keeps it encrypted, in the format of the observations. After the unlock, the page removes this key and opens the form with the day.
- Nobody can reset a forgotten passcode. The lock screen offers **Erase this device**.

### Passkey unlock

With Face ID or a fingerprint, the lock record also holds `passkey`: `{ "id", "salt", "iv", "key" }`.

| Part         | Format                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------- |
| `id`         | The passkey credential id, base64url                                                                                |
| `salt`       | 32 random bytes, base64url, sent as the WebAuthn PRF `eval.first` input                                             |
| Wrapping key | HKDF-SHA256 of the PRF secret, salt `fertility-tracker-lock-passkey:1`, info the `id`, to an AES-256-GCM key        |
| `iv`, `key`  | The same storage key, wrapped with the wrapping key. The additional data is `fertility-tracker-lock-passkey:1:<id>` |

- The passkey is a second way to open the same storage key. The passcode still works, and a passkey can be added only after the passcode opens the lock.
- The passkey needs user verification on a platform authenticator, and the PRF extension. The settings offer it only where the device can check the person.
- Turning the passkey off removes `passkey` from the record. The passkey itself stays on the device until the person deletes it there.

## Backup file

A backup file has the format that the application writes. While `WRITE_SCHEMA_VERSION` is 0, it is a JSON array of observations. The file of **Back up now** is not encrypted. For an encrypted file, read [Encrypted backup file](#encrypted-backup-file). The application restores a backup file in format 0 or in format 1. Read Storage format.

In version 1.30.0 and later, the file name ends with `.ftbackup`. The content is the same JSON. The application also restores an older file that ends with `.json`.

```json
[
  {
    "id": "obs_2026-10-24_1761300000000",
    "date": "2026-10-24",
    "cycleDay": 2,
    "stretch": "10",
    "modifiers": ["K", "L"],
    "frequency": "AD",
    "symptoms": [],
    "intercourse": false,
    "notes": "",
    "isManualPeak": false,
    "stamp": "WHITE_BABY",
    "codeString": "10KLAD",
    "isPeakDay": true
  }
]
```

## Encrypted backup file

**Back up with a password** writes an encrypted backup file. The file name ends with `-encrypted.ftbackup`. The content is a JSON object:

```json
{
  "encryptedBackup": 1,
  "kdf": { "name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": "base64" },
  "cipher": { "name": "AES-GCM", "iv": "base64" },
  "data": "base64"
}
```

| Field             | Value                                                      |
| ----------------- | ---------------------------------------------------------- |
| `encryptedBackup` | The version of the format: `1`                             |
| `kdf.salt`        | 16 random bytes, in base64                                 |
| `kdf.iterations`  | 600,000 when the application writes the file               |
| `cipher.iv`       | 12 random bytes, in base64                                 |
| `data`            | The AES-256-GCM ciphertext with its 16-byte tag, in base64 |

- PBKDF2-SHA256 makes the AES-256 key from the password, the salt and the iterations.
- The plain text is the JSON of a normal backup file. The application compresses it with gzip.
- Before the encryption, the application adds the length of the compressed data in 4 bytes (big-endian). Then it adds zero bytes to the next multiple of 16,384 bytes. Thus, the size of the file does not show the number of observations. The vault uses the same functions ([Padded gzip](vault-format.md#padded-gzip)).
- The additional data of AES-GCM is the text `fertility-tracker-encrypted-backup:1:` followed by the iterations, a colon and the salt in base64. Thus, a change of the salt or of the iterations makes the decryption fail.
- The application restores a file only when `kdf.iterations` is an integer from 600,000 to 10,000,000.
- A wrong password and a changed file give the same result: the decryption fails, and the data does not change.

The functions are in `src/domain/encryptedBackup.ts` (Domain API).

## Observation fields

| Field          | Type                | Required | Description                                                    |
| -------------- | ------------------- | -------- | -------------------------------------------------------------- |
| `id`           | string              | No       | Unique identifier. The application makes one if it is missing. |
| `date`         | string `YYYY-MM-DD` | Yes      | The date of the observation. One observation for each date.    |
| `cycleDay`     | number              | No       | Calculated again after each change.                            |
| `bleeding`     | bleeding code       | No       | `H`, `M`, `L`, `VL` or `B`.                                    |
| `stretch`      | stretch code        | No       | For example `0`, `6` or `10WL`.                                |
| `modifiers`    | array of codes      | No       | Appearance codes, for example `["K", "L"]`. `R` is from 2.9.0. |
| `frequency`    | frequency code      | No       | `X1`, `X2`, `X3` or `AD`.                                      |
| `symptoms`     | array of codes      | No       | `AP`, `RAP` or `LAP`.                                          |
| `intercourse`  | boolean             | No       | `true` if intercourse occurred.                                |
| `notes`        | string              | No       | Free text.                                                     |
| `isManualPeak` | boolean             | No       | `true` if you set this day as the Peak Day.                    |
| `isCycleStart` | boolean             | No       | Your answer to the **New Cycle Start?** question.              |
| `stamp`        | stamp type          | No       | Calculated again after each change.                            |
| `codeString`   | string              | No       | The code of the day. Calculated again from the fields on load. |
| `isPeakDay`    | boolean             | No       | Calculated again after each change.                            |

## TypeScript types

The types are in `src/types/crms.ts`. The code lists are in Observation codes.

```typescript
export const BLEEDING_CODES = ['H', 'M', 'L', 'VL', 'B'] as const;
export type BleedingCode = (typeof BLEEDING_CODES)[number];

export const STRETCH_CODES = ['0', '2', '2W', '4', '6', '8', '10', '10DL', '10SL', '10WL'] as const;
export type MucusStretch = (typeof STRETCH_CODES)[number];

export const MODIFIER_CODES = ['B', 'C', 'C/K', 'G', 'K', 'L', 'P', 'R', 'Y'] as const;
export type MucusModifier = (typeof MODIFIER_CODES)[number];

export const FREQUENCY_CODES = ['X1', 'X2', 'X3', 'AD'] as const;
export type FrequencyCode = (typeof FREQUENCY_CODES)[number];

export const SYMPTOM_CODES = ['AP', 'RAP', 'LAP'] as const;
export type SymptomCode = (typeof SYMPTOM_CODES)[number];

// Subsets: MENSES_BLEEDING_CODES, PEAK_TYPE_STRETCH_CODES, FERTILE_STRETCH_CODES, PEAK_TYPE_MODIFIERS (see observation-codes.md)

export type StampType =
  | 'RED' // Bleeding
  | 'DARK_GREEN' // Dry day
  | 'WHITE_BABY' // Fertile mucus
  | 'LIGHT_GREEN_BABY_1' // Count of three, day 1
  | 'LIGHT_GREEN_BABY_2' // Count of three, day 2
  | 'LIGHT_GREEN_BABY_3' // Count of three, day 3
  | 'YELLOW'; // Shown in the welcome guide only

export interface Observation {
  id: string;
  date: string; // YYYY-MM-DD
  cycleDay: number;
  bleeding?: BleedingCode | undefined;
  stretch?: MucusStretch | undefined;
  modifiers?: MucusModifier[] | undefined;
  frequency?: FrequencyCode | undefined;
  symptoms?: SymptomCode[] | undefined;
  intercourse?: boolean | undefined;
  notes?: string | undefined;
  isManualPeak?: boolean | undefined;
  isCycleStart?: boolean | undefined;
  stamp: StampType;
  codeString: string; // For example "10KLX3 I"
  isPeakDay?: boolean | undefined;
}

export type ObservationInput = { [K in keyof Observation]?: Observation[K] | undefined };

export interface Cycle {
  id: string;
  startDate: string; // YYYY-MM-DD
  observations: Observation[];
  notes?: string | undefined;
}

export type Language = 'en' | 'fr';
export type Theme = 'dark' | 'light';
export type ActiveTab = 'today' | 'chart' | 'calendar' | 'analytics';
```

## Validation of a restored file

When you restore a file, the application does these checks:

- It accepts only format 0 or format 1. Other files cause the restore to fail.
- It ignores an item that has no valid `date`.
- It ignores a code that is not in the lists of Observation codes.
- If two items have the same date, it keeps the last item.
- It calculates `codeString`, `stamp`, `cycleDay` and `isPeakDay` again.
- It makes `codeString` again from the fields. It does not keep other text in a stored `codeString`. For example, `M custom` becomes `M`.

If you have observations, you select **Replace** or **Merge**:

- **Replace** deletes the current observations and keeps only the file. On a synced device, the application first asks where, as for **Delete all data**.
- **Merge** keeps the current observations. A day of the file replaces the current day with the same date.
- If a day of the file is a manual Peak Day, **Merge** removes the other manual Peak Days of that cycle.

The validation is in `src/domain/dataValidator.ts`.
