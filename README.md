# Fertility Tracker

Fertility Tracker is a web application to chart fertility signs with the Creighton Model FertilityCare System (CrMS). You record bleeding and cervical mucus each day with the standard codes. The application gives the stamps, the Peak Day and the cycle statistics automatically.

- **Site:** [fertility-tracker.gsuquet.com](https://fertility-tracker.gsuquet.com)
- **Repository:** [github.com/gsuquet/fertility-tracker](https://github.com/gsuquet/fertility-tracker)
- **License:** [MIT](LICENSE)

> **WARNING:** This application is not a medical device. It does not give medical advice, a diagnosis or a treatment. Use it with a certified FertilityCare Practitioner or Medical Consultant.

## Features

- Record each day with a code, for example `10KLAD`, or with buttons.
- Add each sighting during the day, and get a suggested code to save in the evening.
- Catch up on the days that you did not log.
- Put a daily reminder in your own calendar.
- Get the CrMS stamp of each day: red, green, white with a baby, and light green with a baby for the count of three.
- Get the Peak Day automatically, or set it yourself.
- See your cycles as a paper chart, a monthly calendar or statistics.
- Print a 35-day chart for your practitioner, or save it as a PDF file.
- Make a backup file, with an optional password, and restore it. The app also keeps recent copies in the browser.
- Sync your devices and share a read-only chart with a partner, end-to-end encrypted.
- Use the application in English or French, with a light or dark theme.

Your data stays in your browser. The application has no account and no server database. Optional sync with your devices and a partner sends only an encrypted copy that the server cannot read. It loads no file from a different site, also not the font.

## Start

To run the code on your computer:

```bash
git clone https://github.com/gsuquet/fertility-tracker.git
cd fertility-tracker
mise install          # Node.js 26.12.1, npm 11.20.0, pre-commit, gitleaks
mise run install      # npm ci
mise run hooks        # Git pre-commit and commit-msg hooks
mise run dev          # http://localhost:5173
```

## Documentation

The code and its tests are the specification. A few pages give what must stay stable:

- [Data format](docs/data-format.md): the browser storage and the backup files.
- [Vault format](docs/vault-format.md), [Sync rules](docs/sync-rules.md) and [Relay API](docs/relay-api.md): the encrypted sync.
- [Legal and medical limits](docs/legal-and-medical-limits.md).

To write or change documentation, follow the [style guide](STYLE-GUIDE.md).

## Contribute

1. Make a branch from `main`.
2. Follow the rules in [AGENTS.md](AGENTS.md): a test first, 100% coverage, and readable data of earlier versions.
3. Run all the quality gates with `mise run validate`, the browser tests with `mise run e2e`, and the Lighthouse scores with `mise run lighthouse`.
4. Open a pull request to `main`, with a Conventional Commits title. The CI workflow must pass.

Report a problem or ask for a feature in [GitHub Issues](https://github.com/gsuquet/fertility-tracker/issues).

## License

The code has the [MIT License](LICENSE).

## Trademarks

FertilityCare™ and Creighton Model FertilityCare™ System (CrMS) are trademarks of the Saint Paul VI Institute for the Study of Human Reproduction.

Fertility Tracker is an independent open-source project. It has no connection with the Saint Paul VI Institute, FertilityCare™ Centers of America (FCCA) or FertilityCare™ Centers International (FCCI). These organizations do not approve, certify or sponsor it.
