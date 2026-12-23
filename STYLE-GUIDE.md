# Fertility Tracker style guide

Version 0.1.0, last updated 2026-12-23

## Introduction

Welcome to the project! This style guide is for the people and the coding agents that contribute to Fertility Tracker. It is not for the users of the application. It gives the rules for the documentation of the project.

## Intended audience and scope

Use this guide when you write or review one of these texts:

- `README.md`, `AGENTS.md`, this guide and the pages in `docs/`.
- Issues, pull request descriptions and release notes.
- Code comments. For when to add one, read [AGENTS.md](AGENTS.md).

The text of the user interface is in `src/ui/i18n/en.ts` and `src/ui/i18n/fr.ts`. Only the glossary, the medical wording and the inclusive writing rules apply to it. The interface can use contractions and a more friendly tone.

[AGENTS.md](AGENTS.md) gives the format of commit messages and pull request titles.

## Our preferred style guide

We use the [Google developer documentation style guide](https://developers.google.com/style) for the Fertility Tracker documentation. For a quick summary, read the [Google style guide highlights](https://developers.google.com/style/highlights). The rest of this page gives the rules of this project. When a rule here is different from the Google guide, the rule here wins.

Use standard American spelling, for example "color" and "behavior". Our preferred dictionary is the [American Heritage Dictionary](https://ahdictionary.com/).

### Voice and tone

Many readers do not have English as their first language, and some use machine translation. The application is also about health, so a sentence with two meanings can cause a wrong decision. Thus, our tone is more plain than the tone of the Google guide.

These rules come from [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org/). We use only a part of that standard:

- Write a maximum of 20 words in a step, and a maximum of 25 words in other sentences.
- Write a maximum of 6 sentences in a paragraph.
- Write one instruction in each sentence, and start it with a verb: "Run `mise run validate`."
- Use the active voice and the present tense.
- Do not use contractions. Write "do not" and "cannot".
- Use one word for one meaning. The [glossary](#glossary-of-preferred-terms) gives the word.
- Use "must" for a requirement and "can" for a possibility. Do not use "should", "could" or "might".

### Format

- Write headings in sentence case.
- Start each page with one or two sentences that tell what the page gives.
- Write the names of buttons and fields in bold, as the screen shows them: **Back up now**.
- Put code, commands, file names, values and CrMS codes in code format: `10KLAD`.
- Write dates as `YYYY-MM-DD`.
- Give a number and a unit, not a word such as "fast" or "large".
- Start a warning with **WARNING:** and tell the risk first.
- Use a table with the columns **Condition** and **Result** for a rule with two or more results. The first row that applies gives the result. The last row is **Else**.

## Glossary of preferred terms

The name of the project is **Fertility Tracker**, always with two capital letters. Do not write "FertilityTracker" or "the Tracker". The repository and the package are `fertility-tracker`. The interface has its own names: "Fertility tracker" in English and "Suivi de fertilité" in French.

This table gives the terms to use and the terms to avoid, in alphabetical order:

| Preferred term                | Avoid these terms                          | Explanation                                                                                               |
| ----------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| application                   | app, website, tool                         | Use "app" only in the interface text.                                                                     |
| back up (verb), backup (noun) | backup as a verb, export, save file        | "Back up your data" makes a "backup file". An export is the printed chart or the PDF file.                |
| count of three                | post-peak phase, 3-day count               | The three days after the Peak Day or after fertile-type mucus.                                            |
| Creighton Model, CrMS         | Creighton method, NFP app                  | Write "Creighton Model FertilityCare System (CrMS)" the first time on a page. Then write "CrMS".          |
| cycle day                     | day number, CD                             | Day 1 is the first day of the cycle.                                                                      |
| device                        | phone, client                              | Use "phone" only for a rule that applies to phones only.                                                  |
| fertile-type mucus            | good mucus, fertile discharge              | The mucus that gives a white stamp with a baby.                                                           |
| FertilityCare Practitioner    | doctor, teacher, coach                     | Write "practitioner" after the first time. A Medical Consultant is a different role.                      |
| for example                   | e.g.                                       | Avoid words that are not English.                                                                         |
| observation                   | entry, log, record (nouns)                 | The data of one day. The verb is "record" in the documentation and "log" in the interface.                |
| partner                       | husband, spouse, boyfriend                 | A person who reads a shared chart. In the sync pages, the role of the partner is "reader".                |
| Peak Day                      | peak day, ovulation day, Peak              | Always with two capital letters. The Peak Day is not a measurement of ovulation.                          |
| people with disabilities      | the disabled, disabled people, handicapped | Use inclusive and bias-free language. Read [Accessible writing](#accessible-writing).                     |
| recovery code                 | recovery key, seed, backup code            | The code that opens the vault when all the devices are lost.                                              |
| relay                         | server, back end, cloud                    | The Cloudflare Worker that stores the encrypted vault. For users, "a server that cannot read it" is fine. |
| stamp                         | sticker, color, icon                       | Give the full name: "red stamp", "green stamp", "white stamp with a baby".                                |
| sync                          | synchronize, synchronization               | A noun and a verb.                                                                                        |
| that is                       | i.e.                                       | Avoid words that are not English.                                                                         |
| through                       | via                                        | Avoid words that are not English.                                                                         |
| user, or "you" for the reader | woman, patient, she                        | Read [Inclusive and bias-free writing](#inclusive-and-bias-free-writing).                                 |
| vault                         | account, database                          | The encrypted object on the relay. Use "synced chart" in text for users.                                  |

### Medical wording

Fertility Tracker is not a medical device. [Legal and medical limits](docs/legal-and-medical-limits.md) gives the limits, and each text must agree with them.

- Tell what the application does with the observations. Do not tell the reader what to do about their fertility.
- Do not write that the application predicts, detects or confirms ovulation or a pregnancy.
- Do not call a day "safe", and do not present the application as contraception.
- Write "usual range", not "normal". A value outside the range is not a diagnosis.
- Send each clinical question to a FertilityCare Practitioner or a Medical Consultant.
- Use only invented data in examples and screenshots. Do not publish the chart of a real person.

## Topic types and templates

Give each page one type. Start from the matching template of [The Good Docs Project](https://gitlab.com/tgdp/templates):

| Type            | Use it for                                            | Template                                                                         |
| --------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| API reference   | The routes of the relay                               | [API reference](https://gitlab.com/tgdp/templates/-/tree/main/api-reference)     |
| Concept         | The reasons for a design, or background               | [Concept](https://gitlab.com/tgdp/templates/-/tree/main/concept)                 |
| How-to guide    | The steps of one task                                 | [How-to](https://gitlab.com/tgdp/templates/-/tree/main/how-to)                   |
| Reference       | Facts that must stay stable, such as the data formats | [Reference](https://gitlab.com/tgdp/templates/-/tree/main/reference)             |
| Troubleshooting | A problem, its cause and its solution                 | [Troubleshooting](https://gitlab.com/tgdp/templates/-/tree/main/troubleshooting) |
| Tutorial        | A lesson with a known result                          | [Tutorial](https://gitlab.com/tgdp/templates/-/tree/main/tutorial)               |

The code and its tests are the specification. Before you add a page, make sure that the code cannot give the same information. Put a new page in `docs/`, and link to it from the **Documentation** section of `README.md`.

## General writing tips

For general tips about writing, read:

- [Write the Docs: style guides](https://www.writethedocs.org/guide/writing/style-guides/)
- [18F Content Guide](https://guides.18f.org/content-guide/)

## Accessible writing

Write documentation that supports people with disabilities, and people who use different input methods and devices. Accessible text is also clearer for everyone.

- Give each image an alternative text that tells what the image shows.
- Do not use color alone to give information. Write "the red stamp (bleeding)", not "the red days".
- Write a link text that tells the destination. Do not use "here" or "this page".
- Do not skip a heading level.
- Do not use only a position to identify a part of the screen, for example "the button on the right". Give its name.

For more information, read:

- [Write accessible documentation: Google](https://developers.google.com/style/accessibility)
- [Accessibility guidelines and requirements: Microsoft](https://learn.microsoft.com/en-us/style-guide/accessibility/accessibility-guidelines-requirements)
- [Writing for accessibility: Mailchimp](https://styleguide.mailchimp.com/writing-for-accessibility/)

## Inclusive and bias-free writing

Write with respect for all people. Fertility is a private subject, and the readers have different bodies, families, beliefs and reasons to chart.

- Write to the reader as "you". For a different person, write "the user" and "they".
- Do not assume the gender of the user, the partner or the practitioner.
- Do not assume that the user is married, has a partner, or wants or avoids a pregnancy.
- Use neutral and exact words for the body: "bleeding", "mucus", "intercourse". Do not use euphemisms or jokes.
- Do not judge an observation, a cycle or a missing day. Write "not logged", not "forgotten".

For more information, read:

- [Inclusive documentation: Google](https://developers.google.com/style/inclusive-documentation)
- [Conscious Style Guide](https://consciousstyleguide.com/)
- [Bias-free communication: Microsoft](https://learn.microsoft.com/en-us/style-guide/bias-free-communication)
- [Guidelines for inclusive language: Linguistic Society of America](https://www.lsadc.org/guidelines_for_inclusive_language)

## Using linters

No linter checks the writing rules of this page. The author and the reviewer check them.

The pre-commit hooks check the end of each file, the spaces at the end of lines and the line endings. They run on each commit after `mise run hooks`, and CI runs them on each pull request. To run them on all the files:

```bash
pre-commit run --all-files
```

## How the style guide is updated

The maintainer, [@gsuquet](https://github.com/gsuquet), owns this guide. There is no fixed review date. The guide changes when a rule is missing, wrong or not clear.

1. To propose a change, open a [GitHub issue](https://github.com/gsuquet/fertility-tracker/issues) or a pull request.
2. In the pull request, change the rule, the version and the date at the top of this page.
3. Add a row to the [revision history](#revision-history). For a new or a different rule, also add a row to the [decision log](#decision-log).

A new rule applies to new text and to text that you change. You do not have to correct the other pages at the same time.

## Revision history

This guide uses the Major.Minor.Patch [semantic versioning](https://semver.org/) convention:

- **Major:** a rule changes, so that correct text becomes incorrect.
- **Minor:** a new rule, term or section.
- **Patch:** a correction that does not change a rule.

| Edition | Date       | Lead author | Description                    |
| ------- | ---------- | ----------- | ------------------------------ |
| 0.1.0   | 2026-12-23 | gsuquet     | First draft of the style guide |

## Decision log

The merge of the pull request is the agreement of the maintainer.

| Ref | Date       | Description                                                                                         | Agreed to by |
| --- | ---------- | --------------------------------------------------------------------------------------------------- | ------------ |
| 1   | 2026-12-23 | Use the Google developer documentation style guide as the default guide, with American spelling.    | gsuquet      |
| 2   | 2026-12-23 | Keep the sentence rules of Simplified Technical English, which the documentation used before 2.0.0. | gsuquet      |
| 3   | 2026-12-23 | Use "application" in the documentation and "app" in the interface.                                  | gsuquet      |
| 4   | 2026-12-23 | Do not add a linter for the writing rules. Version 2.0.0 removed the earlier documentation check.   | gsuquet      |

This guide is based on the style guide template of [The Good Docs Project](https://gitlab.com/tgdp/templates/-/tree/main/style-guide).
