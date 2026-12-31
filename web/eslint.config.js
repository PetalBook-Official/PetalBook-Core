import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import prettier from 'eslint-config-prettier'

export default tseslint.config(
  { ignores: ['dist', 'dist-official', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  // A link for another person is made by lib/publicAddress and nowhere else: an app's page is at an address nobody
  // else can open. The files left out read the page's address to move the browser, to compare
  // it, or to name it in an error message.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/**/*.test.{ts,tsx}',
      'src/testing/**',
      'src/lib/publicAddress.ts',
      'src/lib/orgHost.ts',
      'src/lib/viewAs.ts',
      'src/api/client.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "MemberExpression[object.object.name=/^(window|globalThis|document|self)$/][object.property.name='location'][property.name=/^(origin|host|hostname|href)$/]",
          "MemberExpression[object.name='location'][property.name=/^(origin|host|hostname|href)$/]",
          "VariableDeclarator[init.property.name='location'] > ObjectPattern > Property[key.name=/^(origin|host|hostname|href)$/]",
          "VariableDeclarator[init.name='location'] > ObjectPattern > Property[key.name=/^(origin|host|hostname|href)$/]",
          "MemberExpression[object.name='document'][property.name=/^(URL|documentURI)$/]",
          "MemberExpression[property.name='baseURI']",
        ].map((selector) => ({
          selector,
          message: "The page's address is not one to give to another person: use lib/publicAddress.",
        })),
      ],
    },
  },
  // Last, so it switches off the rules that only deal with formatting.
  prettier,
)
