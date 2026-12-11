const path = require('path');

module.exports = {
  root: true,
  env: {
    browser: true,
    es2022: true,
    node: true,
    jest: true,
  },
  parser: '@typescript-eslint/parser',
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
    ecmaFeatures: {
      jsx: true,
    },
    project: [
      './packages/shared/tsconfig.json',
      './apps/desktop/tsconfig.json',
      './apps/mobile/tsconfig.json',
      './scripts/tsconfig.json',
    ],
    tsconfigRootDir: __dirname,
  },
  extends: ['airbnb', 'airbnb/hooks', 'airbnb-typescript', 'prettier'],
  settings: {
    react: {
      version: '18.3',
    },
    'import/core-modules': ['electron'],
    'import/resolver': {
      node: {
        extensions: ['.ts', '.tsx', '.js', '.jsx'],
      },
    },
  },
  ignorePatterns: [
    'dist',
    'out',
    'release',
    'coverage',
    'node_modules',
    'playwright-report',
    'test-results',
    'apps/mobile/android',
    '*.cjs',
    '*.mjs',
  ],
  rules: {
    'import/prefer-default-export': 'off',
    'max-len': [
      'error',
      {
        code: 100,
        ignoreUrls: true,
        ignoreStrings: true,
        ignoreTemplateLiterals: true,
        ignoreRegExpLiterals: true,
      },
    ],
    'react/react-in-jsx-scope': 'off',
    'react/require-default-props': 'off',
    'react/jsx-props-no-spreading': 'off',
    'no-plusplus': ['error', { allowForLoopAfterthoughts: true }],
    'no-restricted-syntax': 'off',
    'no-continue': 'off',
    'import/no-extraneous-dependencies': [
      'error',
      {
        packageDir: [
          __dirname,
          path.join(__dirname, 'packages/shared'),
          path.join(__dirname, 'apps/desktop'),
          path.join(__dirname, 'apps/mobile'),
        ],
        devDependencies: [
          'apps/desktop/src/**',
          'apps/mobile/src/**',
          'scripts/**',
          '**/*.test.ts',
          '**/*.test.tsx',
          '**/__tests__/**',
          '**/e2e/**',
          '**/electron.vite.config.ts',
          '**/vite.config.ts',
          '**/capacitor.config.ts',
          '**/playwright.config.ts',
          '**/jest.config.cjs',
        ],
      },
    ],
  },
  overrides: [
    {
      files: ['scripts/**/*.ts'],
      rules: {
        'no-console': 'off',
        'import/extensions': [
          'error',
          'ignorePackages',
          {
            ts: 'always',
          },
        ],
      },
    },
  ],
};
