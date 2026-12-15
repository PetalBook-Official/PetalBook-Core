import type { SetupMessages } from '../setupTypes.ts'

export const setupEn: SetupMessages = {
  connect: {
    title: (name: string) => `Connect your ${name} account`,
    intro: 'Follow the steps. If the app is already installed, use “Advanced” to authorize it directly.',
    ready: {
      title: (name: string) => `Sign in to ${name} first`,
      body: (name: string) =>
        `Sign in to ${name} in this browser, with the account you want to connect. Repositories of an organisation need an owner of the organisation to agree.`,
      open: (name: string) => `Open ${name}`,
    },
    app: {
      title: 'Install and authorize on GitHub',
      body: 'The button on the next step opens the App’s page on GitHub: choose “Install”, then which repositories PetalBook may use (all of them, or a few). Installing authorizes it in the same step.',
      install: (app: string) => `See ${app}’s installation page`,
    },
    allow: {
      title: (name: string) => `Allow PetalBook to use your ${name} account`,
      body: (name: string) =>
        `“Connect” goes to ${name} to ask you to confirm. Once you do, you come back here and the account is connected.`,
    },
    back: {
      title: 'Come back here',
      body: 'Once it is connected this page shows your account, and spaces can sync to its repositories. You can disconnect here at any time.',
    },
  },
  org: {
    title: 'Install the GitHub App on an organisation',
    intro:
      'An organisation’s GitHub account has to agree through its owner. Follow the steps, or use “Advanced” to write the organisation’s name directly.',
    owner: {
      title: 'Check that you may install',
      body: 'Only owners of a GitHub organisation can install an app. If you are not one, GitHub sends the request to an owner, and the organisation shows up here once they agree.',
      open: 'Open your organisations on GitHub',
    },
    name: {
      title: 'Write the organisation’s name',
      body: 'The name in its GitHub address: for github.com/acme write acme.',
      needed: 'Fill in the organisation’s name first.',
    },
    go: {
      title: 'Install on GitHub',
      body: '“Install” opens GitHub: choose the organisation, then the repositories PetalBook may use, and confirm. You come back here when it is done.',
    },
  },
  remote: {
    title: 'Set up the space’s remote repository',
    intro:
      'Sync this space’s files with a Git repository. Follow the steps; if you already have the address and credential, use “Advanced” to fill them in directly.',
    repo: {
      title: 'Get a repository ready',
      body: 'On your Git host (GitHub, GitLab, Gitea or your own server) make a repository for this space’s files. It can be empty, or already have content.',
      github: 'Create a repository on GitHub',
    },
    way: {
      title: 'Choose how PetalBook signs in',
      body: 'An SSH key is the usual choice (it is given to this one repository only). An access token, or your connected GitHub account, work too.',
    },
    key: {
      title: 'Add the public key to the repository',
      body: 'In the repository’s settings add a “deploy key”, paste the public key below, and allow it to write.',
      copy: 'Public key',
      make: 'Make a key first.',
    },
    token: {
      title: 'Create an access token',
      body: 'On your host make an access token that can read and write only this repository (permission: contents write, or “repo”), and write it below with the user name. The token is kept on the server and never shown again.',
      needed: 'Fill in the token first.',
    },
    github: {
      title: 'Choose the repository',
      body: 'Pick one from your GitHub account and the installed App, or write owner/name.',
      needed: 'Choose a repository first.',
    },
    address: {
      title: 'Write the repository’s address and branch',
      body: 'Paste the repository’s address below. An SSH address looks like git@host:owner/name.git; an https address starts with https://. Leave the branch empty for the repository’s default.',
      needed: 'Fill in the repository’s address first.',
    },
    connect: {
      title: 'Connect and check',
      body: 'On connecting, PetalBook first tries to reach the repository, then starts the first sync. If it fails the page says why: go back to the steps above and change it.',
      action: 'Connect',
    },
  },
}
