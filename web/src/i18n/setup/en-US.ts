import type { SetupMessages } from '../setupTypes.ts'

export const setupEn: SetupMessages = {
  connect: {
    title: (name: string) => `Connect your ${name} account`,
    intro: 'Follow the steps. If the app is already installed, use “Advanced” to authorize it directly.',
    ready: {
      title: (name: string) => `Sign in to ${name} first`,
      body: (name: string) =>
        `Sign in to ${name} with the account you want to connect. Repositories of an organization need an owner of the organization to agree.`,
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
    title: 'Install the GitHub App on an organization',
    intro:
      'An organization’s GitHub account has to agree through its owner. Follow the steps, or use “Advanced” to write the organization’s name directly.',
    owner: {
      title: 'Check that you may install',
      body: 'Only owners of a GitHub organization can install an app. If you are not one, GitHub sends the request to an owner, and the organization shows up here once they agree.',
      open: 'Open your organizations on GitHub',
    },
    name: {
      title: 'Write the organization’s name',
      body: 'The name in its GitHub address: for github.com/acme write acme.',
      needed: 'Fill in the organization’s name first.',
    },
    go: {
      title: 'Install on GitHub',
      body: '“Install” opens GitHub: choose the organization, then the repositories PetalBook may use, and confirm. You come back here when it is done.',
    },
  },
  remote: {
    title: 'Set up the space’s remote repository',
    intro:
      'Sync this space’s files with a Git repository. Follow the steps; if you already have the address and credential, use “Advanced” to fill them in directly.',
    repo: {
      title: 'Get a repository ready',
      body: 'On your Git host (GitHub, GitLab, Gitea or your own server) create a repository for this space’s files. It can be empty, or already have content.',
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
      make: 'Create a key first.',
    },
    token: {
      title: 'Create an access token',
      body: 'On your host create an access token that can read and write only this repository (permission: contents write, or “repo”), and write it below with the user name.',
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
  github: {
    title: 'Set up the GitHub App',
    intro:
      'Try “create it for me” first, which creates the App on GitHub in one go; or register it on GitHub by hand and copy its values back here. If you already have an App, use “Advanced” to fill it in directly.',
    auto: {
      title: 'Create the App for me (the easiest)',
      body: 'Write the organization below (empty creates it in your own GitHub account) and press “Create”. GitHub asks you to confirm, then sends you back here with everything saved. After this step you are done; to register it by hand instead, press “Next”.',
    },
    manual: {
      title: 'By hand: register the App on GitHub',
      body: 'On GitHub, under Settings, Developer settings, GitHub Apps, choose New GitHub App: installable on any account, “Request user authorization (OAuth) during installation” ticked, with the Contents (read and write), Metadata (read) and Repository creation (read and write) permissions. Add Administration (read and write) only if the server is to delete repositories in the site’s storage organization. Give it these addresses:',
      open: 'Open GitHub’s page for a new App',
      callback: 'Callback URL',
      webhook: 'Webhook URL',
      signin: 'Sign-in callback URL',
      noPublic: 'The server has no public address yet: set one first (--public-url).',
    },
    keys: {
      title: 'By hand: create the key and note the values',
      body: 'Once it is registered, on the App’s page: note the App ID; press “Generate a private key” to download the .pem file; note the Client ID and create a Client secret; if the webhook is on, note its secret too.',
    },
    fill: {
      title: 'Fill the values in here',
      body: 'Write the App ID and the private key (the whole .pem file), then the Client ID and secret. The key and the secrets are kept encrypted and never shown again.',
      needed: 'Fill in the App ID and the private key first.',
      action: 'Check and save',
    },
  },
  forge: {
    title: 'Add a Git host',
    intro:
      'Follow the steps: say where the host is, register an OAuth application on it, then copy the keys it gives you back here. If you know the values, use “Advanced” to fill them in directly.',
    host: {
      title: 'Where the host is',
      body: 'Choose the kind of host, write its host name (for example gitlab.example.com) and a short id. The id is lowercase letters, digits and “-”, cannot be changed later, and is in the callback address.',
      needed: 'Fill in the host name and the id first.',
    },
    register: {
      title: 'Register an OAuth application on the host',
      body: 'Sign in to the host, open its Applications settings and create a new application: any name, and the address below as its redirect URI. On GitLab tick the api scope; Gitea needs no scope. When it is created, the page shows a Client ID and a Secret.',
      open: 'Open the host’s application settings',
      callback: 'Redirect URI',
      noPublic: 'The server has no public address yet: set one first (--public-url).',
    },
    keys: {
      title: 'Copy the host’s values here',
      body: 'Write the Client ID and the Secret. The secret is kept encrypted and never shown again.',
      needed: 'Fill in the Client ID and the Secret first.',
    },
    save: {
      title: 'Check and save',
      body: 'On saving, PetalBook asks the host whether the application works. You can check it again at any time on the host’s card.',
      action: 'Check and save',
    },
  },
  sso: {
    title: 'Add a sign-in provider',
    intro:
      'Follow the steps: name it and choose its kind, register PetalBook at your identity provider, then copy the values it gives you back here. If you know them, use “Advanced” to fill them in directly.',
    name: {
      title: 'Name it and choose its kind',
      body: 'The name is on the sign-in button; the slug is in the callback address, is lowercase letters, digits and “-”, and cannot be changed later. Choose OpenID Connect (most identity providers) or SAML.',
      needed: 'Fill in the slug and the name first.',
    },
    oidc: {
      title: 'Register PetalBook at the identity provider (OpenID Connect)',
      body: 'At the identity provider create a web application (an OIDC client) using the authorization code flow, and give it the address below as an allowed redirect URI. When it is created, note the Issuer, the Client ID and the Client secret.',
      redirect: 'Redirect URI',
    },
    saml: {
      title: 'Register PetalBook at the identity provider (SAML)',
      body: 'At the identity provider create a SAML application and give it the values below, or let it import the metadata address. Choose email or a persistent identifier as the NameID, never a transient one. When it is created, copy the identity provider’s own metadata address.',
      acs: 'ACS URL (Assertion Consumer Service)',
      entity: 'Service provider Entity ID',
      metadata: 'Metadata URL',
    },
    github: {
      title: 'Register an OAuth app on GitHub',
      body: 'On GitHub, under Settings, Developer settings, OAuth Apps, create an app and give the address below as its Authorization callback URL. When it is created, note the Client ID and generate a Client secret. For GitHub Enterprise do this on its own address.',
      redirect: 'Authorization callback URL',
      open: 'Open GitHub’s OAuth apps',
    },
    oauth2: {
      title: 'Register PetalBook at the identity provider (OAuth 2.0)',
      body: 'At the provider create an application and give it the callback address below. Note the Client ID and the secret, and the provider’s authorization, token and user info addresses.',
      redirect: 'Redirect URI',
    },
    values: {
      title: 'Copy the identity provider’s values here',
      body: 'Fill in what is below. It can be added with some of it missing, and completed later.',
    },
    create: {
      title: 'Add it and test it',
      body: 'Once it is added, press “Test” on its row in the list to confirm with a real sign-in that it works; it can stay off until you have.',
      action: 'Add',
    },
    template: {
      title: (name: string) => `Add sign-in with ${name}`,
      register: (name: string) => `Register PetalBook at ${name}`,
      registerBody:
        'On the page below create an application (an OAuth client), give it the redirect address, and when it is created note its Client ID and secret.',
      open: (name: string) => `Open ${name}’s developer page`,
      values: 'Copy its values here',
      valuesBody: 'The slug and the name can stay as they are; the rest is what the other side gave you.',
    },
  },
  scim: {
    title: 'Connect your identity provider (SCIM)',
    intro:
      'Let an identity provider such as Entra ID or Okta make and remove the organization’s people for you. If you know the values, use “Advanced” to set it up directly.',
    enable: {
      title: 'Turn SCIM on',
      body: 'Turn the switch on first. While it is off the provider’s requests are refused.',
      needed: 'Turn the switch on first.',
    },
    token: {
      title: 'Create a token',
      body: 'A token lets one connection of the provider act for this organization. Give it a name (for example Entra ID) and press “Create a token”. It is shown once, when it is created: copy it at once.',
      needed: 'Create a token first.',
    },
    paste: {
      title: 'Give the address and the token to the provider',
      body: 'In the identity provider create a provisioning connection: in Entra ID write the address as the tenant URL, in Okta as the SCIM connector base URL; write the token as the secret token or bearer token.',
      base: 'SCIM base URL',
      token: 'Token',
      gone: 'The token is no longer shown. If you did not copy it, go back, revoke it and create a new one.',
    },
    test: {
      title: 'Check that it is connected',
      body: 'In the identity provider press its “Test connection” or start a sync, then come back and press “Test the connection” here.',
      notYet: 'The provider has not called yet. Check the address and the token, and try again.',
    },
  },
  mail: {
    title: 'Set up outgoing mail (SMTP)',
    intro:
      'Lets PetalBook send invitations, password resets and other mail. Get the SMTP details from your mail provider, fill them in, save, and send a test message. If you know them, use “Advanced” to fill them in directly.',
    smtp: {
      title: 'Ask your mail provider for the SMTP details',
      body: 'Sign in to your mail service (company mail, Gmail, SendGrid, Mailgun or your own mail server) and find its “SMTP” or “third-party client” settings: the server address, the port, the encryption (STARTTLS is usually 587, TLS usually 465), the user name, the password (many services want a separate app password or API key), and the sender address you may use.',
    },
    fill: {
      title: 'Fill in the details',
      body: 'Write what you were given into the form below. Mail is only sent once “Enabled” is on. When it is filled in, press “Save” in the bar at the bottom of the page; you can go on once it is saved.',
      needed: 'Fill it in and save first.',
    },
    test: {
      title: 'Send a test message',
      body: 'Type one of your own addresses and send a test message. If it arrives, mail is set up. If it does not, check the details above and try again.',
    },
  },
  siteStorage: {
    title: 'Set up the site’s storage (a GitHub organization)',
    intro:
      'Lets PetalBook keep spaces in a GitHub organization. Create the organization on GitHub, install the site’s GitHub App on it, then give the installation id here.',
    org: {
      title: 'Create an organization on GitHub',
      body: 'Create an organization just for the spaces’ repositories; do not use a personal account or one that is in use. If you already have one for this, go to the next step.',
      open: 'Open GitHub’s new organization page',
    },
    install: {
      title: 'Install the site’s GitHub App on it',
      body: 'Open the site’s GitHub App (the one set up under Connections), press “Install”, choose this organization and give it all repositories. When it is installed, the number at the end of that page’s address is the installation id, for example 12345678 in …/installations/12345678. Note it.',
    },
    id: {
      title: 'Give the installation id',
      body: 'Write the number from the previous step and confirm. Afterwards “Check” on the target verifies it again.',
      action: 'Use it as the site’s storage',
      needed: 'Write the installation id (digits only) to go on.',
    },
  },
}
