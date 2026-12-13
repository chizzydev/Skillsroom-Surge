// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config')
const expoConfig = require('eslint-config-expo/flat')

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/**', 'android/**', 'ios/**', '.expo/**', '.local/**'],
  },
  {
    files: ['app.config.cjs', 'scripts/**/*.cjs'],
    languageOptions: { globals: { __dirname: 'readonly', Buffer: 'readonly' } },
  },
  {
    files: ['tests/**/*.mjs'],
    languageOptions: { globals: { Buffer: 'readonly' } },
  },
])
