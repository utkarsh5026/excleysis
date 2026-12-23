# Working on Excleysis

- Every change that people using the site would notice gets an entry at the top of `NEWS` in `src/news.ts`, in the same pull request. It shows in the "What's new" panel. Say what they can do now, in plain words. Skip it for refactors, tests and dependency updates.
- Before pushing, run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run e2e`.
