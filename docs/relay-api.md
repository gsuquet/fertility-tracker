# Relay API

This page gives the rules of the relay: the routes in `/api/`, the access tokens and the R2 objects. The vault object is in [Vault format](vault-format.md).

**Source files:** [src/relay/](../src/relay/), with the Worker entry [src/relay/worker.ts](../src/relay/worker.ts)

The relay is the code of the Cloudflare Worker that also serves the application (Deployment). It stores only encrypted objects. It cannot read the days, because it has no key.

## Environment

| Binding              | Content                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| `VAULTS`             | The R2 bucket. Without it, each route answers `503` with the error `unavailable`.                |
| `RELAY_HOST`         | Optional. The host that the relay accepts. The default is `fertility-tracker.gsuquet.com`.       |
| `ACCESS_TEAM_DOMAIN` | The team domain of Cloudflare Access, for example `example.cloudflareaccess.com`.                |
| `ACCESS_AUD`         | The AUD tag of the Access application that protects the relay.                                   |
| `ACCESS_CHECK`       | Optional. `off` turns the Access check off, for `wrangler dev` only. Never set it in production. |

`wrangler.json` gives the `VAULTS` binding to the bucket `fertility-tracker-vaults` (Set up the sync relay). Each deploy that reads `wrangler.json` has the binding. Only a run without the binding, for example a unit test, gets `503`.

## Cloudflare Access

Cloudflare Access protects the application and the relay. Access signs a JWT for each request that it lets through, in the `Cf-Access-Jwt-Assertion` header. The relay checks this token itself ([src/relay/access.ts](../src/relay/access.ts)), so that a change of the Access application cannot open the relay to anyone:

- The signature is RS256, with a public key of `https://<team domain>/cdn-cgi/access/certs` whose `kid` is the `kid` of the token. The relay keeps the keys for one hour. A token with an unknown `kid` loads the keys again.
- `iss` is `https://<team domain>`, `aud` contains `ACCESS_AUD`, `exp` is in the future, and `nbf`, when present, is not.
- `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are in `vars` in `wrangler.json`. They are identifiers, not secrets. The AUD tag must be of the Access application that covers the relay host. It is in Zero Trust, Access, Applications, the application, Overview. An application that you delete and make again has a new tag.
- When more than one application lists the host, Access uses only one of them. To see its AUD tag, open `https://<relay host>/api/` without a sign-in: the `kid` in the address of the sign-in page is the tag. With another tag in `ACCESS_AUD`, each sync gets `401 access`.
- `keep_vars` in `wrangler.json` keeps the variables of the dashboard at each deploy. Without it, a deploy deletes them. A value in `vars` replaces the value of the dashboard.
- For `wrangler dev`, put `ACCESS_CHECK=off` and `RELAY_HOST=localhost` in a `.dev.vars` file, which Git ignores.

## All routes

| Condition                                       | Answer                     |
| ----------------------------------------------- | -------------------------- |
| The host of the request is not the relay host   | `403`, error `host`        |
| The Access variables are missing or not valid   | `503`, error `access`      |
| The Access token is missing or not valid        | `401`, error `access`      |
| The `VAULTS` binding is missing                 | `503`, error `unavailable` |
| The path is not a route of this page            | `404`, error `notFound`    |
| The method is not a method of the route         | `405`, error `method`      |
| The id in the path is not 16 bytes in base64url | `400`, error `invalid`     |

- Each answer has `Cache-Control: no-store`. An error answer is the JSON `{ "error": "<code>" }`.
- The relay writes no log.
- A token is `Authorization: Bearer <token>`. The relay compares the SHA-256 of the token in base64url with the `tokenHash` of each member of the stored vault.

## Vault routes

`GET /api/vaults/<vault id>` gives the vault object:

| Condition                                 | Answer                                  |
| ----------------------------------------- | --------------------------------------- |
| The vault does not exist                  | `404`, error `notFound`                 |
| The token is missing or not of a member   | `401`, error `token`                    |
| `If-None-Match` has the ETag of the vault | `304`, no text, with its `ETag`         |
| **Else**                                  | `200`, the object text, with its `ETag` |

A device sends `If-None-Match` with the ETag of the vault that it read or wrote last. A `304` tells it that the vault did not change, so it does not download and decrypt the vault again. The token check comes first: a `304` goes only to a member.

`PUT /api/vaults/<vault id>` writes the vault object. The body must be at most 1 MB (1,048,576 bytes). The relay reads only the header, without a signature check: it cannot know the trusted signing key. It checks that the ciphertext and the signature are base64url text, but does not decode them.

| Condition                                                                   | Answer                           |
| --------------------------------------------------------------------------- | -------------------------------- |
| The body is more than 1 MB                                                  | `413`, error `tooLarge`          |
| The body is not a vault object, or its `vaultId` is not the id of the path  | `400`, error `invalid`           |
| The request has no `If-Match` and no `If-None-Match: *`                     | `428`, error `condition`         |
| `If-None-Match: *`, and the body is more than 256 KB (262,144 bytes)        | `413`, error `tooLarge`          |
| `If-None-Match: *`, and the vault exists                                    | `412`, error `changed`           |
| `If-None-Match: *`, and the token is not of an owner in the new keyring     | `403`, error `owner`             |
| `If-Match`, and the vault does not exist                                    | `404`, error `notFound`          |
| `If-Match`, and the token is missing or not of a member of the stored vault | `401`, error `token`             |
| `If-Match`, and the token is of a reader                                    | `403`, error `owner`             |
| `If-Match`, and the ETag is not the ETag of the stored vault                | `412`, error `changed`           |
| `If-Match`, and the counter is not the stored counter plus 1                | `409`, error `counter`           |
| `If-Match`, and the body is more than the growth limit                      | `413`, error `tooLarge`          |
| **Else**                                                                    | `200`, `{}`, with the new `ETag` |

- An update uses a conditional R2 write with the ETag. When a different write occurs first, the answer is `412`.
- After an update, the relay copies the object to `history/<vault id>/<date>` when that copy does not exist. `date` is the UTC date of the update. Thus, the first update of each day makes the copy.
- The first row that applies gives the answer.
- The growth limit is the larger of 256 KB and the size of the stored vault plus 64 KB (65,536 bytes).
- A new vault gets no history copy. An update adds at most 256 KB to the vault.
- The first update of each UTC day also adds a history copy of up to 1 MB. The lifecycle rule deletes it after 30 days.

`DELETE /api/vaults/<vault id>` deletes the vault and each history copy `history/<vault id>/*`. The owner device deletes the recovery object first, because the relay cannot find it from the vault id ([deleteSharedVault()](../src/sync/membership.ts)). Each device of the vault then gets `404` and stops syncing.

| Condition                               | Answer                  |
| --------------------------------------- | ----------------------- |
| The vault does not exist                | `404`, error `notFound` |
| The token is missing or not of a member | `401`, error `token`    |
| The token is of a reader                | `403`, error `owner`    |
| **Else**                                | `204`                   |

## Recovery routes

The object `recovery/<lookup id>` holds the lookup object of the recovery code. Its R2 metadata has the vault id.

| Route                              | Condition                                                                     | Answer                               |
| ---------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------ |
| `GET /api/recovery/<lookup id>`    | The object exists. No token is necessary.                                     | `200`, the object text               |
| `GET /api/recovery/<lookup id>`    | The object does not exist                                                     | `404`, error `notFound`              |
| `PUT /api/recovery/<lookup id>`    | The body is more than 4 KB, or `X-Vault-Id` is not 16 bytes in base64url      | `413` `tooLarge`, or `400` `invalid` |
| `PUT /api/recovery/<lookup id>`    | The token is not of an owner of the vault of `X-Vault-Id`                     | `401` `token`, or `403` `owner`      |
| `PUT /api/recovery/<lookup id>`    | No `If-Match` and no `If-None-Match: *`                                       | `428`, error `condition`             |
| `PUT /api/recovery/<lookup id>`    | `If-None-Match: *` and the object exists, or `If-Match` with a different ETag | `412`, error `changed`               |
| `PUT /api/recovery/<lookup id>`    | `If-Match`, and the object does not exist                                     | `404`, error `notFound`              |
| `PUT /api/recovery/<lookup id>`    | `If-Match`, and the vault id in the metadata is not `X-Vault-Id`              | `403`, error `owner`                 |
| `PUT /api/recovery/<lookup id>`    | **Else**                                                                      | `200`, `{}`, with the `ETag`         |
| `DELETE /api/recovery/<lookup id>` | The object does not exist                                                     | `404`, error `notFound`              |
| `DELETE /api/recovery/<lookup id>` | The token is not of an owner of the vault in the metadata                     | `401` `token`, or `403` `owner`      |
| `DELETE /api/recovery/<lookup id>` | **Else**                                                                      | `204`                                |

## Invite routes

The object `invites/<invite id>` holds the messages of one [invitation](vault-format.md#invitation). Its R2 metadata has the vault id and the creation time. The relay does not check the content of a message, except the `tokenHash` of the join request.

| Message   | Sender                   | The relay accepts it when                 |
| --------- | ------------------------ | ----------------------------------------- |
| `request` | The new device, no token | The object has no `request`               |
| `offer`   | An owner                 | The object has a `request` and no `offer` |
| `reveal`  | The new device           | The object has an `offer` and no `reveal` |
| `answer`  | An owner                 | The object has a `reveal` and no `answer` |

- "An owner" is a token of an owner of the vault in the metadata.
- "The new device" is a token whose hash is the `tokenHash` of the join request.
- An invitation that is more than 24 hours old is not available. Each route then answers `404` with the error `notFound`.

| Route                                     | Condition                                                                      | Answer                               |
| ----------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------ |
| `PUT /api/invites/<invite id>`            | `X-Vault-Id` is not 16 bytes in base64url                                      | `400`, error `invalid`               |
| `PUT /api/invites/<invite id>`            | The token is not of an owner of the vault of `X-Vault-Id`                      | `401` `token`, or `403` `owner`      |
| `PUT /api/invites/<invite id>`            | The object exists                                                              | `412`, error `changed`               |
| `PUT /api/invites/<invite id>`            | **Else**                                                                       | `200`, `{}`, with the `ETag`         |
| `GET /api/invites/<invite id>`            | The object does not exist                                                      | `404`, error `notFound`              |
| `GET /api/invites/<invite id>`            | The token is not of the new device or of an owner                              | `401` `token`, or `403` `owner`      |
| `GET /api/invites/<invite id>`            | **Else**                                                                       | `200`, the messages, with the `ETag` |
| `POST /api/invites/<invite id>/<message>` | The body is more than 4 KB, or it is not a JSON object                         | `413` `tooLarge`, or `400` `invalid` |
| `POST /api/invites/<invite id>/<message>` | The object does not exist                                                      | `404`, error `notFound`              |
| `POST /api/invites/<invite id>/request`   | The `tokenHash` of the body is not 32 bytes in base64url                       | `400`, error `invalid`               |
| `POST /api/invites/<invite id>/<message>` | The token is not of the sender of the message                                  | `401` `token`, or `403` `owner`      |
| `POST /api/invites/<invite id>/<message>` | The object does not have the message before it, or it has this message already | `409`, error `step`                  |
| `POST /api/invites/<invite id>/<message>` | A different write occurs first                                                 | `412`, error `changed`               |
| `POST /api/invites/<invite id>/<message>` | **Else**                                                                       | `200`, `{}`, with the `ETag`         |
| `DELETE /api/invites/<invite id>`         | The object does not exist                                                      | `404`, error `notFound`              |
| `DELETE /api/invites/<invite id>`         | The token is not of the new device or of an owner                              | `401` `token`, or `403` `owner`      |
| `DELETE /api/invites/<invite id>`         | **Else**                                                                       | `204`                                |

- The messages are the JSON object `{ "request", "offer", "reveal", "answer" }`, without the messages that the object does not have yet.
- The first row that applies gives the answer.

## Service worker

The service worker ignores each request to `/api/`. Thus, the browser never gets a vault from the cache (Offline use and installation).

## CPU budget

A Worker on the Free plan of Cloudflare gets 10 ms of CPU for each request. `npm run test:relay-perf` (`scripts/perf/relay.perf.test.ts`) measures the `GET`, the `GET` with `304` and the `PUT` of a vault in Node, with the code of the Worker and a bucket in memory. It runs in CI for each pull request.

| Vault                                  | Budget of the p95 |
| -------------------------------------- | ----------------- |
| 9 years of daily charting, about 50 KB | 5 ms              |
| A vault at the size limit, about 1 MB  | 20 ms             |

The second budget only catches a regression: a vault of that size is far above the size of a real chart.
