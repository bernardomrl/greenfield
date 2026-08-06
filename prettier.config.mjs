/**
 * Prettier configuration.
 *
 * This file lists only deliberate deviations from Prettier's defaults, so that
 * every entry below is a decision rather than noise. Indentation is absent on
 * purpose: two spaces, no tabs, is already the default and is what the project
 * wants, so restating it would obscure which choices were actually made.
 *
 * @see https://prettier.io/docs/options
 * @type {import("prettier").Config}
 */
const config = {
  singleQuote: true,
  printWidth: 90,
};

export default config;
