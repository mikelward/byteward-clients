# Privacy

Last updated December 31, 2026

This page covers the Byteward browser extension for Chrome, Edge, and Firefox. Byteward is an
unofficial extension for Bitwarden accounts, and isn't affiliated with Bitwarden, Inc. It has no
ads or analytics, and never sells your data.

## Your vault

Byteward has no servers of its own. It works with the server you choose when you log in:
`bitwarden.com`, `bitwarden.eu`, or one run by you or someone else.

Your passwords, cards, identities, notes, and passkeys are encrypted in your browser before they
are sent to that server. The server never gets your master password, only a value derived from it
that proves you know it. Byteward's maintainer can't see your vault, your master password, or your
account.

The server sees your email address, your browser type and extension version, an ID for this
installation, and your IP address. If you create an account in Byteward, it also gets your name
and password hint (if you enter them) and whether you want emails from Bitwarden. If you belong to
an organization, the server may also be told when you view, copy, or fill its items or export your
vault, for the organization's event logs. What the server keeps is covered by the privacy policy
of whoever runs it; for Bitwarden's own servers, that's
[Bitwarden's privacy policy](https://bitwarden.com/privacy/).

## In your browser

Byteward keeps an encrypted copy of your vault and your extension settings in your browser's
extension storage so it works offline. Logging out deletes your vault and account data, while
some general extension preferences (such as autofill, badge, and notification settings) stay
saved until you uninstall the extension. Uninstalling the extension removes everything stored by
Byteward in your browser.

- **Autofill, passkeys, and HTTP authentication:** Byteward reads the current tab's URL and
  inspects web pages locally to find login, card, identity, and passkey fields, show matching
  counts on the toolbar icon, and offer autofill or saving credentials. This happens in your
  browser. Byteward doesn't keep or send what it sees on the pages you visit, unless you choose to
  save an item.
- **Clipboard:** when you copy a username, password, verification code, or other field, Byteward
  writes it to your clipboard. If you turn on automatic clipboard clearing, Byteward checks the
  clipboard when the timer fires so it only clears a value that it copied itself.
- **Biometric unlock (optional):** if you turn on desktop unlock, Byteward talks only to a locally
  installed Bitwarden or Byteward desktop app on the same computer through the browser's native
  messaging API. Your fingerprint or face data never reaches the extension.

## Other services

Byteward also contacts these when you use their features, and each one sees your IP address:

- **Website icons:** the website addresses in your saved logins are sent to your server, or to
  Bitwarden's icon server, to fetch their icons. Turn off **Show website icons** in Settings to
  stop this.
- **Have I Been Pwned:** when you check whether a password has been leaked, only the first five
  characters of its SHA-1 hash are sent. The password can't be worked out from them.
- **Email alias services** (such as addy.io, SimpleLogin, Fastmail, or DuckDuckGo): contacted only
  if you configure one in the generator.
- **Two-step login providers** (such as Duo): contacted only if you enabled that provider on your
  account.

## Bug reports

Byteward can keep a local diagnostic log in your browser to help track down bugs. Nothing leaves
your browser unless you open **Settings > About > Send bug report** and choose to copy or save the
report and share it yourself.

A report includes the extension and SDK versions, your server address and server configuration,
and the diagnostic log. Byteward masks values that look like passwords, verification codes, keys,
and card numbers, but the log can still include details such as website or email addresses. You
can review and edit the report before sharing it.

Reports shared with Byteward's maintainer are used only to fix the problem, and deleted if you
ask.

## Deleting your data

Logging out removes your vault and account data from your browser; uninstalling the Byteward
extension removes any remaining local extension settings as well. To delete your account and
everything stored on the server, open your server's account deletion page and follow the
confirmation link sent to your email:

- [bitwarden.com](https://vault.bitwarden.com/#/recover-delete)
- [bitwarden.eu](https://vault.bitwarden.eu/#/recover-delete)

For any self-hosted server, contact whoever runs it. The server's own privacy policy covers how
long it keeps backups or logs afterwards.

## Children

Byteward isn't meant for children under 13.

## Changes and contact

Changes to this policy are made in this file, and its history is public in
[byteward-clients](https://github.com/mikelward/byteward-clients/commits/main/docs/privacy.md).
Questions go to [byteward-clients issues](https://github.com/mikelward/byteward-clients/issues).
