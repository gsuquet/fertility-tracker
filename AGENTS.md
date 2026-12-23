# Rules for coding agents

These rules apply to each change in this repository. They apply to people too.

## Workflow

1. Write a test that fails before you change the behavior. Then write the minimum code that makes it pass.
2. Keep coverage at 100% for statements, branches, functions and lines. Do not add coverage ignore comments. Remove code that no test can reach.
3. Let the code and the tests explain the behavior. Add a comment only when the reason is not clear from the code.
4. Keep the browser data and the backup files of earlier versions readable. The golden files in `src/compat/fixtures/` must pass. When you change a format, update [Data format](docs/data-format.md) or [Vault format](docs/vault-format.md).
5. When you change the documentation, follow the [style guide](docs/style-guide.md).
6. Before you push, run `mise run validate`. All the checks must pass.

## Versions

- Increase the version in `package.json` once for each pull request, at the merge.
- The notes of the release are `settings.releaseNotes` in `src/ui/i18n/en.ts` and `fr.ts`.

## Tools

- Pin each tool and each dependency to an exact version.
- Put each task in a shell file in `.mise/tasks/`.
- The UI is SolidJS 2 in `src/ui/`. The rules of the method are in `src/domain/`, without UI code.
- `npm run dev` with `#gallery` in the address shows the parts of the UI. The gallery is not in the build.

## Commits

- Write each commit message and each pull request title in the Conventional Commits format: `type(scope)!: description`. The types are in `scripts/commits/checkCommitMessage.ts`.
- Install the `commit-msg` hook with `mise run hooks`. It checks each commit message.
- A squash merge uses the pull request title as the commit message. CI checks the title.
