# CPL Platform

Runs the Coding Premier League at Anokha'27. Start with [SPEC.md](SPEC.md) and your list in [tasks/](tasks/plan.md).

## Run it on a new laptop

Install these first:

- [Git](https://git-scm.com/downloads)
- [Node.js 24](https://nodejs.org/) (npm comes with it)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/), started and running
- [Google Chrome](https://www.google.com/chrome/), for the browser tests

Then:

```sh
git clone https://github.com/RagaVyshnaviM/CPL_Xkernel.git
cd CPL_Xkernel
npm install
npx supabase start
npm run dev
```

Open <http://localhost:5173> to see the login page. In another terminal, `npm run accounts` creates test logins (organiser, super admin and two teams) and prints their password.

The first `npx supabase start` downloads several gigabytes, so do it on a good connection.

## Commands

| Task | Command |
|---|---|
| Local database | `npx supabase start`, and `npx supabase stop` when done |
| Reset database | `npx supabase db reset` |
| Run web and API | `npm run dev` |
| Test logins (local only) | `npm run accounts` |
| Type check | `npm run typecheck` |
| Lint | `npm run lint` |
| Unit and database tests (needs the database) | `npm test` |
| Browser tests | `npm run e2e` |
| Load test | `npm run load` (arrives with task C9) |
| Build | `npm run build` |

## Layout

| Folder | What is in it |
|---|---|
| `web/` | React app (Vite, Tailwind CSS) |
| `api/` | Express API. Node runs the TypeScript directly, so there is no compile step |
| `shared/` | Zod schemas and types used by both |
| `supabase/migrations/` | The database. Never edit a merged migration; Developer 1 adds a new one |
| `e2e/` | Playwright tests |

Imports between files need the `.ts` or `.tsx` extension.
