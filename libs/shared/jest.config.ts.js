/* eslint-env node */

/** @type {import('jest').Config} */
module.exports = {
  testMatch: ["**/+(*.)+(spec).+(ts)"],

  // Workaround for a memory leak that crashes tests in CI:
  // https://github.com/facebook/jest/issues/9430#issuecomment-1149882002
  // Also anecdotally improves performance when run locally
  maxWorkers: 8,
  workerIdleMemoryLimit: "1500MiB",

  setupFiles: ["<rootDir>/../../libs/shared/polyfill-node-globals.ts"],

  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        // Jest does not use tsconfig.spec.json by default.
        // Each project's tsconfig.spec.json sets isolatedModules: true to avoid
        // full typechecking in Jest workers (faster tests, avoids ts-jest memory
        // leak: https://github.com/kulshekhar/ts-jest/issues/1967#issuecomment-697494014).
        // See https://bitwarden.atlassian.net/browse/EC-497 for more info.
        tsconfig: "<rootDir>/tsconfig.spec.json",
        astTransformers: {
          before: ["<rootDir>/../../libs/shared/es2020-transformer.ts"],
        },
      },
    ],
  },
};
