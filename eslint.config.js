import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';
export default ts.config({ ignores: ['**/node_modules/**', '**/.next/**', '**/dist*/**', '**/.expo/**', 'apps/*/public/**', '**/*.d.ts', '.local/**'] }, ...ts.configs.recommended, {
  linterOptions: { reportUnusedDisableDirectives: 'off' },
  plugins: { 'react-hooks': hooks, '@next/next': { rules: { 'no-img-element': { create: () => ({}) } } } },
  rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error', '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }], '@typescript-eslint/no-unused-expressions': 'off' } });
