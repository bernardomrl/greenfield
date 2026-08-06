/** @type {import("lint-staged").Configuration} */
const config = {
  '*.{ts,tsx,mjs}': [
    'eslint --max-warnings 0 --no-warn-ignored --fix',
    'prettier --write',
  ],
  '*.{json,md,css}': ['prettier --write'],
};

export default config;
