/** @type {import('jest').Config} */
const includeMobile = process.env.ONECHAT_INCLUDE_MOBILE === '1';

const commonTransform = {
  '^.+\\.tsx?$': [
    'ts-jest',
    {
      tsconfig: {
        jsx: 'react-jsx',
        module: 'CommonJS',
        moduleResolution: 'Node',
        esModuleInterop: true,
        isolatedModules: true,
      },
    },
  ],
};

const commonMapper = {
  '^@onechat/shared/channels$': '<rootDir>/packages/shared/src/channels.ts',
  '^@onechat/shared$': '<rootDir>/packages/shared/src/index.ts',
  '^@renderer/(.*)$': '<rootDir>/apps/desktop/src/renderer/$1',
  '^@mobile/(.*)$': '<rootDir>/apps/mobile/src/$1',
  '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
};

module.exports = {
  collectCoverageFrom: [
    'packages/shared/src/**/*.ts',
    'apps/desktop/src/**/*.{ts,tsx}',
    ...(includeMobile ? ['apps/mobile/src/**/*.{ts,tsx}'] : []),
    'scripts/release-utils.ts',
    '!**/__tests__/**',
    '!**/*.d.ts',
    '!apps/desktop/src/main/index.ts',
    '!apps/desktop/src/renderer/main.tsx',
    ...(includeMobile ? ['!apps/mobile/src/main.tsx'] : []),
  ],
  coverageDirectory: '<rootDir>/coverage',
  coverageReporters: ['text', 'lcov', 'json-summary'],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
  projects: [
    {
      displayName: 'shared',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/packages/shared/src/**/*.test.ts'],
      transform: commonTransform,
      moduleNameMapper: commonMapper,
    },
    {
      displayName: 'desktop-main',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/apps/desktop/src/main/**/*.test.ts'],
      transform: commonTransform,
      moduleNameMapper: commonMapper,
    },
    {
      displayName: 'desktop-preload',
      testEnvironment: 'jsdom',
      testMatch: ['<rootDir>/apps/desktop/src/preload/**/*.test.ts'],
      transform: commonTransform,
      moduleNameMapper: commonMapper,
    },
    {
      displayName: 'desktop-renderer',
      testEnvironment: 'jsdom',
      testMatch: ['<rootDir>/apps/desktop/src/renderer/**/*.test.{ts,tsx}'],
      transform: commonTransform,
      moduleNameMapper: commonMapper,
    },
    ...(includeMobile
      ? [
          {
            displayName: 'mobile-shell',
            testEnvironment: 'jsdom',
            testMatch: ['<rootDir>/apps/mobile/src/**/*.test.{ts,tsx}'],
            transform: commonTransform,
            moduleNameMapper: commonMapper,
          },
        ]
      : []),
    {
      displayName: 'scripts',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/scripts/**/*.test.ts'],
      transform: commonTransform,
      moduleNameMapper: {
        ...commonMapper,
        '^(\\.{1,2}/.*)\\.ts$': '$1',
      },
    },
  ],
};
