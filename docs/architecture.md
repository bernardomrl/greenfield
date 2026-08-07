# Architecture

Normative rules for **code and architecture** only.

> **Out of scope for this document:** infrastructure, deployment, CI/CD, Git workflow,
> branching, commits, environments and repository operations.

---

## 1. Stack

| Concern                   | Choice                                                 |
| ------------------------- | ------------------------------------------------------ |
| Framework                 | Next.js 16 (App Router)                                |
| Runtime / package manager | Bun                                                    |
| Language                  | TypeScript 5, `strict: true`                           |
| Styling                   | Tailwind CSS 4                                         |
| Component base            | Shadcn on **Base UI** (not Radix)                      |
| Server state              | TanStack Query                                         |
| Forms                     | TanStack Form                                          |
| Validation                | Zod v4                                                 |
| Backend                   | Supabase (Postgres, Auth, Storage) via `@supabase/ssr` |
| Transactional email       | Resend (Supabase custom SMTP)                          |
| URL state                 | nuqs                                                   |
| Bundler                   | Turbopack (default in Next.js 16, dev and build)       |
| React Compiler            | Not enabled (see `roadmap.md`, D-19)                   |

---

## 2. Architecture — Feature-Sliced Design

### 2.1 Layers

Top to bottom. **A module may only import from layers strictly below it.**

| Layer        | Responsibility                                                                                                                                     | May import from                  |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `app/`       | Next.js routing only: `page.tsx`, `layout.tsx`, `error.tsx`, route handlers. No UI, no business logic.                                             | all layers below                 |
| `bootstrap/` | One-off global configuration and providers (Query client, theme, analytics). Replaces the classic FSD `app` layer to avoid colliding with Next.js. | `widgets` and below              |
| `widgets/`   | Composition of features into self-contained page blocks. The only legal place for cross-feature communication.                                     | `features`, `entities`, `shared` |
| `features/`  | Isolated user actions and use cases.                                                                                                               | `entities`, `shared`             |
| `entities/`  | Core domain objects, their data access and base schemas.                                                                                           | `shared`                         |
| `shared/`    | Design system, base UI, external clients, pure utilities. **No business logic.**                                                                   | nothing                          |

### 2.2 Hard import rules

1. **Downward only.** Never import from a layer above.
2. **No sibling imports.** A slice must never import another slice of the same layer.
   A feature importing a feature is forbidden — compose them in `widgets/`.
3. **`bootstrap/` is top-level.** Only `app/` may import from it.
4. **Public API only.** Never import an internal segment of another slice.
   `import { x } from "@/features/auth-otp"` ✅ ·
   `import { x } from "@/features/auth-otp/model/schema"` ❌
   `shared/` is exempt: it holds segments, not slices, so `@/shared/ui/button` and
   `@/shared/api/supabase` are the intended import form, not a violation.
5. Rules 1–4 are enforced by `eslint-plugin-boundaries` at severity `error`. Since
   Next.js 16 `next build` no longer lints, a boundary violation fails the `lint` job,
   never the build.

Imports resolve through a single alias, `@/*` → `./src/*`. There is no per-layer alias
and no `baseUrl`: the layer must stay visible in the import path, and a bare specifier
must never resolve from the source root.

### 2.3 Slice anatomy

```
src/features/profile-avatar/
├── ui/            # components
├── model/         # schemas, types, query keys, client-side logic
├── api/           # server actions, services, query/mutation hooks
├── lib/           # slice-local pure helpers
├── config/        # slice-local constants
└── index.ts       # public API — the ONLY legal entry point
```

`index.ts` is mandatory in every slice and exports the minimum surface required.
An export that nothing outside the slice consumes must not be in `index.ts`.

### 2.4 Architectural exceptions

Two files live outside the layer hierarchy because the framework requires it.
They are exceptions, not precedents:

| File           | Reason                                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/**`   | Next.js file-system routing. Kept intentionally thin.                                                                                                     |
| `src/proxy.ts` | Next.js 16 renamed `middleware.ts` to `proxy.ts` and requires it at the root of `src/`. It only refreshes the Supabase session cookie — never authorizes. |

---

## 3. Naming conventions

Files are **kebab-case**, always. Suffixes are **singular**.

| Suffix          | Content                                                    |
| --------------- | ---------------------------------------------------------- |
| `.schema.ts`    | Zod schemas                                                |
| `.service.ts`   | Business logic and Supabase calls                          |
| `.action.ts`    | Next.js Server Actions                                     |
| `.query.ts`     | TanStack Query read hooks                                  |
| `.mutation.ts`  | TanStack Query mutation hooks                              |
| `use-[name].ts` | Custom React hooks                                         |
| `.type.ts`      | TypeScript types and interfaces                            |
| `.config.ts`    | Static configuration objects                               |
| `.util.ts`      | Pure functions                                             |
| _(no suffix)_   | Visual components — `auth-otp-form.tsx`, `user-avatar.tsx` |

Identifiers: `PascalCase` for components and types, `camelCase` for functions and
variables, `SCREAMING_SNAKE_CASE` for module-level constants.

---

## 4. Rendering model

- **React Server Components by default.**
- `"use client"` is allowed **only on tree leaves**: interactive widgets, forms,
  components using hooks or browser APIs.
- `app/page.tsx` **never awaits**. It renders the shell and mounts widgets wrapped in
  `<Suspense>`. Data fetching happens inside the suspended child, not in the page.
- Passing a server-only value into a client component is a boundary error — pass
  serialized data, never a client instance or a service function.

---

## 5. Data layer

### 5.1 Supabase clients

All Supabase infrastructure is consolidated in `src/shared/api/supabase/`:

```
src/shared/api/supabase/
├── client.ts          # createBrowserClient
├── server.ts          # createServerClient (cookies)
├── database.type.ts   # generated by the Supabase CLI — never edited by hand
└── index.ts
```

### 5.2 Dependency injection

Services never instantiate a client. The caller passes it in:

```ts
export async function getProfileById(
  supabase: SupabaseClient<Database>,
  id: string,
): Promise<Profile | null> {
  /* ... */
}
```

This keeps services callable from Server Actions, route handlers and RSC without
duplicating client creation logic, and makes them trivially testable later.

### 5.3 Service placement

| Kind of service                                                               | Location                                      |
| ----------------------------------------------------------------------------- | --------------------------------------------- |
| Pure data access for one entity (CRUD, single-table reads)                    | `entities/[entity]/api/[entity].service.ts`   |
| Orchestration of a use case (multiple entities, side effects, storage, email) | `features/[feature]/api/[feature].service.ts` |

If a service touches more than one entity, it is a feature service by definition.

### 5.4 Typing

`database.type.ts` is the source of truth for table shapes. Domain types derive from
it (`Tables<"profiles">`) rather than being re-declared by hand.

---

## 6. Server Actions and error handling

### 6.1 Contract

Every Server Action returns `ActionResult`:

```ts
export type ActionResult<T = undefined> =
  | { success: true; data: T }
  | { success: false; error: string; fieldErrors?: Record<string, string[]> };
```

### 6.2 Error classification

| Class                                                        | Handling                                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Expected (business rule, Zod validation, known auth failure) | Return `{ success: false, ... }`. Zod field issues are flattened into `fieldErrors`. |
| Unexpected (network, unmapped Postgres error, bug)           | `throw` — caught by `error.tsx` / Error Boundary.                                    |

Supabase auth errors are mapped to friendly, user-facing messages through a single
mapping utility. Never surface a raw Supabase error string to the UI.

### 6.3 Server Action rules

- Location: `api/` segment of the owning slice. Never in `app/`.
- Always start with `"use server"`.
- Always re-validate input with the Zod schema, regardless of client validation.
- Always carry JSDoc (see §16).

---

## 7. Validation (Zod v4)

| Schema kind                              | Location                                       |
| ---------------------------------------- | ---------------------------------------------- |
| Domain base schema (shape of the entity) | `entities/[entity]/model/[entity].schema.ts`   |
| Form / action input schema               | `features/[feature]/model/[feature].schema.ts` |

Feature schemas may import and extend entity schemas. A schema is written **once** and
consumed by both TanStack Form (real-time client validation) and the Server Action
(authoritative server validation). Duplicated validation logic is a defect.

---

## 8. Reads and writes

### 8.1 Reads

Prioritize **direct RSC fetching**. Do not reach for TanStack Query on a page that can
resolve its data on the server. Query is justified when the read is client-driven:
filtering, pagination, polling, or data mutated in the same view.

### 8.2 Writes — the official pipeline

```
service → server action → mutation hook → component
```

Every write follows this chain. No component calls a service or a Supabase client
directly.

### 8.3 TanStack Query conventions

- Query keys come from **typed factories** living in the slice's `model/` segment.
  Never inline a key array in a component.
- Server-side `prefetchQuery` + `HydrationBoundary` for critical data that is also
  client-managed.
- Optimistic updates where latency is perceptible (toggles, avatar, inline edits),
  always with rollback on error.

### 8.4 Forbidden

`useEffect` for data fetching. No exceptions.

---

## 9. State management

| State kind                                             | Tool                 |
| ------------------------------------------------------ | -------------------- |
| Local UI state                                         | `useState`           |
| State reflected in the URL (filters, pagination, tabs) | `nuqs`               |
| Server state                                           | TanStack Query       |
| Global client state                                    | Avoided. No Zustand. |

Complex `useReducer` logic requires justification. Server state must never be copied
into local state.

---

## 10. Auth and authorization in code

- `src/proxy.ts` **only refreshes the session cookie**. It performs no authorization.
- Authorization is enforced by a single utility, `requireUser()`, invoked in protected
  layouts and route handlers. It reads the session and redirects when absent.
- The RBAC role (`user` | `admin`) lives as a **custom claim in the JWT**, populated by
  a Supabase Auth Hook. Role checks read the claim — **never** query `profiles` to
  authorize.
- RLS is the last line of defense and is assumed to be active on every table. Client-
  side checks are UX, not security.

---

## 11. Uploads and image handling

Avatars are processed **client-side before upload**:

1. Read the file into a `<canvas>`.
2. Resize to the configured maximum edge.
3. Convert to **WebP at ~0.8 quality**.
4. Upload the resulting blob to Supabase Storage.
   No server-side image processing, no `sharp`, no Storage transformations. Limits and
   accepted MIME types live in the slice's `config/` segment.

---

## 12. Environment variables (code side)

Two fail-fast Zod-validated modules:

| File             | Contents                                               |
| ---------------- | ------------------------------------------------------ |
| `browser-env.ts` | Only `NEXT_PUBLIC_*` values                            |
| `server-env.ts`  | Server secrets. Must start with `import "server-only"` |

Both modules live in `src/shared/config/` and are imported as
`@/shared/config/browser-env` and `@/shared/config/server-env`. `shared/` holds
segments rather than slices, so §2.2 rule 4 does not apply and there is no barrel
to route through.

Importing `server-env.ts` from a client component is a hard error. Never read
`process.env` directly anywhere else in the codebase.

---

## 13. UI and styling

- Shadcn + Base UI primitives live in `shared/ui/`. Treat generated components as
  vendored source: edit them to fit the design system, but keep the API stable.
- `cn()` (clsx + tailwind-merge) is mandatory for conditional class composition.
- Design tokens are CSS variables consumed by Tailwind. No hardcoded hex values in
  components.
- Accessibility rests on Base UI primitives. Do not hand-roll dialogs, popovers,
  selects or menus.
- `next/image` is mandatory for remote images.

---

## 14. TypeScript rules

- `strict: true`, extended by five flags: `noUncheckedIndexedAccess`,
  `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noFallthroughCasesInSwitch` and
  `noImplicitOverride`. The consequences below are normative, not stylistic.
- `any` is forbidden — use `unknown` plus a type guard, or generics.
- Indexed access yields `T | undefined`. Narrow it; do not silence it with `!`.
- Type-only imports and exports carry the `type` modifier. This matters most in a
  slice's `index.ts`: `export type { Profile }` for types, plain `export` for values.
- `enum`, runtime `namespace`, parameter properties and `import =` are unavailable.
  Domain unions derive from Zod schemas (`z.infer`), never from a TypeScript `enum`.
- `satisfies` for configuration objects, to keep inference while enforcing shape.
- Prefer `type` for unions and derived shapes, `interface` for extensible object
  contracts.
- Non-null assertions (`!`) and unchecked `as` casts require a `// why:` comment.

---

## 15. Loading and error UX

- `loading.tsx` is **forbidden**: it blocks navigation at the route level.
- Use granular `<Suspense>` with skeletons co-located next to the component they
  replace. A skeleton must match the final layout to avoid layout shift.
- `error.tsx` exists per route group to catch thrown, unexpected errors.

---

## 16. Comments and documentation

- **JSDoc is mandatory** on everything exported through a slice's `index.ts` and on
  every Server Action.
- Comments explain **why** — a business constraint, a workaround, a non-obvious
  trade-off. Never **what**; the syntax already says that.
- A comment that restates the code is deleted on review.

---

## 17. File size and complexity

Qualitative criterion: **Single Responsibility Principle**. No line limits. If a file
needs "and" to describe what it does, split it. If a component mixes data access,
orchestration and presentation, split it by segment.

---

## 18. Automated testing

Out of scope for the MVP, by explicit decision. **Do not generate test files, test
scripts or testing dependencies** unless the decision is reversed in `roadmap.md`.
Code must nonetheless remain testable: pure functions, injected clients, no hidden
singletons.
