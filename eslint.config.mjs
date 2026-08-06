// eslint.config.mjs
import js from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import boundaries from 'eslint-plugin-boundaries';
import { strict as boundariesStrict } from 'eslint-plugin-boundaries/config';
import perfectionist from 'eslint-plugin-perfectionist';
import { defineConfig, globalIgnores } from 'eslint/config';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';

// Element patterns resolve against this path, and `lint` does not always run
// from the repository root.
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)));

const eslintConfig = defineConfig([
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
  ]),

  // Core ESLint rules. Must come before the TypeScript configs below, which
  // switch off the core rules that have a type-aware replacement.
  { name: 'greenfield/js-recommended', ...js.configs.recommended },

  ...nextVitals,
  ...nextTs,

  {
    name: 'greenfield/typescript-type-checked',
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        // Resolves each file's TSConfig through TypeScript's own project
        // service, the same API the editor uses.
        projectService: true,
      },
    },
  },

  {
    name: 'greenfield/project-rules',
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',

      // Separate statements, not inline: `verbatimModuleSyntax` preserves an
      // emptied `import {} from "..."` as a side-effect import, and separate
      // type imports make that state unreachable.
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],

      // Unused-code detection lives here rather than in tsconfig (D-28).
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          ignoreRestSiblings: true,
          varsIgnorePattern: '^_',
        },
      ],

      // Server Actions are legitimately passed to `<form action>`, which React
      // types as returning void.
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
    },
  },

  {
    name: 'greenfield/import-order',
    plugins: { perfectionist },
    rules: {
      // The group order mirrors the FSD layer hierarchy bottom-up, so the
      // import block of any file reads as a map of the layers it depends on.
      // Legality is enforced by eslint-plugin-boundaries; this rule only makes
      // a violation visible before the linter reports it.
      'perfectionist/sort-imports': [
        'error',
        {
          environment: 'bun',
          newlinesBetween: 1,
          order: 'asc',
          type: 'natural',

          // Only the single alias defined in D-26. The rule's own default also
          // treats `~/` and `#` as internal, which this project does not use.
          internalPattern: ['^@/.+'],

          // A separate type import ties with its value counterpart on path;
          // this keeps the type import directly above it.
          fallbackSort: { type: 'type-import-first', order: 'asc' },

          // `ts-equals-import` is absent from this list on purpose:
          // `erasableSyntaxOnly` (D-25) makes `import =` unavailable.
          groups: [
            'type-import',
            ['value-builtin', 'value-external'],
            'shared',
            'entities',
            'features',
            'widgets',
            'bootstrap',
            'value-internal',
            ['type-parent', 'type-sibling', 'type-index'],
            ['value-parent', 'value-sibling', 'value-index'],
            'style',
            'side-effect',
            'unknown',
          ],

          // Custom groups outrank predefined ones, so a layer import lands here
          // whether it is a type or a value import.
          customGroups: [
            { groupName: 'shared', elementNamePattern: '^@/shared/.+' },
            { groupName: 'entities', elementNamePattern: '^@/entities/.+' },
            { groupName: 'features', elementNamePattern: '^@/features/.+' },
            { groupName: 'widgets', elementNamePattern: '^@/widgets/.+' },
            // `bootstrap/` is a single element, so the canonical import is the
            // bare `@/bootstrap` — the subpath must be optional.
            {
              groupName: 'bootstrap',
              elementNamePattern: '^@/bootstrap(?:/.+)?$',
            },
          ],
        },
      ],
    },
  },

  {
    // Root-level configuration files are not part of the TSConfig, so the
    // type-aware rules have no program to run against.
    name: 'greenfield/config-files',
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },

  {
    name: 'greenfield/fsd-boundaries',
    files: ['src/**/*.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      ...boundariesStrict.settings,
      'boundaries/root-path': projectRoot,

      // Element patterns match folders. `partialMatch: false` anchors them at
      // the root, so a future `src/features/x/widgets/` can never be mistaken
      // for the widgets layer.
      'boundaries/elements': [
        { type: 'app', pattern: 'src/app', partialMatch: false },
        { type: 'bootstrap', pattern: 'src/bootstrap', partialMatch: false },
        {
          type: 'widget',
          pattern: 'src/widgets/*',
          partialMatch: false,
          capture: ['slice'],
        },
        {
          type: 'feature',
          pattern: 'src/features/*',
          partialMatch: false,
          capture: ['slice'],
        },
        {
          type: 'entity',
          pattern: 'src/entities/*',
          partialMatch: false,
          capture: ['slice'],
        },
        // Segments, not slices: one element, and deep imports stay legal.
        { type: 'shared', pattern: 'src/shared', partialMatch: false },
      ],

      // `proxy.ts` is a single file outside the layer hierarchy, and element
      // patterns describe folders — so it is classified as a file category
      // instead (architecture.md §2.4).
      'boundaries/files': [{ pattern: 'src/proxy.ts', category: 'proxy' }],

      'import/resolver': { typescript: { alwaysTryTypes: true } },
    },
    rules: {
      ...boundariesStrict.rules,

      // Siblings and deep imports need no policy: nothing allows them, and the
      // default denies. Intra-slice imports are skipped by `checkInternals`,
      // external packages by `checkAllOrigins` — both false by default.
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            {
              from: { element: { type: 'app' } },
              allow: {
                to: [
                  {
                    element: {
                      type: ['bootstrap', 'widget', 'feature', 'entity'],
                      fileInternalPath: 'index.ts',
                    },
                  },
                  { element: { type: 'shared' } },
                ],
              },
            },
            {
              from: { element: { type: 'bootstrap' } },
              allow: {
                to: [
                  {
                    element: {
                      type: ['widget', 'feature', 'entity'],
                      fileInternalPath: 'index.ts',
                    },
                  },
                  { element: { type: 'shared' } },
                ],
              },
            },
            {
              from: { element: { type: 'widget' } },
              allow: {
                to: [
                  {
                    element: {
                      type: ['feature', 'entity'],
                      fileInternalPath: 'index.ts',
                    },
                  },
                  { element: { type: 'shared' } },
                ],
              },
            },
            {
              from: { element: { type: 'feature' } },
              allow: {
                to: [
                  { element: { type: 'entity', fileInternalPath: 'index.ts' } },
                  { element: { type: 'shared' } },
                ],
              },
            },
            {
              from: { element: { type: 'entity' } },
              allow: { to: { element: { type: 'shared' } } },
            },
            {
              from: { file: { categories: 'proxy' } },
              allow: { to: { element: { type: 'shared' } } },
            },
          ],
        },
      ],
    },
  },

  // Last: switches off every rule that would fight Prettier.
  eslintConfigPrettier,
]);

export default eslintConfig;
