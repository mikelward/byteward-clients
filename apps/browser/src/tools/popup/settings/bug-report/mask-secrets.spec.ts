import { maskSecrets } from "./mask-secrets";

describe("maskSecrets", () => {
  it.each([
    [
      "a password in JSON",
      '{"username":"bob","password":"a\\"b"}',
      '{"username":"bob","password":"•••"}',
    ],
    ["a PIN and a code", '{"pin":1234,"totp":"JBSW","id":7}', '{"pin":"•••","totp":"•••","id":7}'],
    ["a key object", '{"userKey":{"keyB64":"abc"},"id":7}', '{"userKey":"•••","id":7}'],
    ["a list of bytes", '{"privateKey":[1,2,3],"id":7}', '{"privateKey":"•••","id":7}'],
    ["a hidden field", '{"value":"0000","type":1}', '{"value":"•••","type":1}'],
    [
      "a hidden field with its name in between",
      '{"value":"0000","name":"Door","type":1},{"value":"kept","name":"a","type":0}',
      '{"value":"•••","name":"Door","type":1},{"value":"kept","name":"a","type":0}',
    ],
    [
      "a hidden field, type first",
      '{"type":1,"name":"a","value":"0"}',
      '{"type":1,"name":"a","value":"•••"}',
    ],
    [
      "a token",
      '{"access_token":"abc","token_type":"Bearer"}',
      '{"access_token":"•••","token_type":"Bearer"}',
    ],
    [
      "an SDK log line",
      "login email=a@example.com password=a b, id=7",
      "login email=a@example.com password=•••, id=7",
    ],
    [
      "a URL token",
      "https://example.com/hub?access_token=a.b&id=7",
      "https://example.com/hub?access_token=•••&id=7",
    ],
    [
      "a URL sign-in code",
      "https://example.com/?code=ABC&state=x",
      "https://example.com/?code=•••&state=x",
    ],
    ["a URL password", "https://bob:hunter2@example.com/", "https://bob:•••@example.com/"],
    ["an authenticator key", "otpauth://totp/bob?secret=ABC ok", "otpauth://••• ok"],
    ["encrypted data", "bad 2.aGVsbG8gd29ybGQhIQ==|c2VjcmV0|bWFj in vault", "bad ••• in vault"],
    ["a JSON web token", "got eyJhbGciOi.eyJzdWIi.c2ln here", "got ••• here"],
    [
      "a key by its shape",
      "hash r5CFRR+n9NQI8a525FY+0BPR0HGOjVJX0cR1KEMnIOo= sent",
      "hash ••• sent",
    ],
    [
      "a private key",
      "-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY----- end",
      "-----BEGIN PRIVATE KEY-----••• end",
    ],
    ["plain text", "Password: hunter2", "Password: •••"],
    [
      "a passphrase with spaces",
      "Password: correct horse battery staple, id 7\nnext line",
      "Password: •••, id 7\nnext line",
    ],
    ["only the token in a sentence", "Token: abc123 has expired", "Token: ••• has expired"],
    ["a header", "Authorization: Bearer abc", "Authorization: •••"],
  ])("masks %s", (_, input, expected) => {
    expect(maskSecrets(input)).toBe(expected);
    expect(maskSecrets(expected)).toBe(expected);
  });

  it.each([
    ["a card number in text", "saw 4111 1111 1111 1111 twice", "saw •••1111 twice"],
    ["a 15-digit card number", "amex 3782-822463-10005.", "amex •••0005."],
    [
      "a card",
      '{"number":"4111111111111111","code":"123","expYear":"2030"}',
      '{"number":"•••1111","code":"•••","expYear":"2030"}',
    ],
    [
      "a mistyped card number",
      '{"cardNumber":"4111111111111112","cvv":"987"}',
      '{"cardNumber":"•••1112","cvv":"•••"}',
    ],
  ])("masks all but the last four digits of %s", (_, input, expected) => {
    expect(maskSecrets(input)).toBe(expected);
    expect(maskSecrets(expected)).toBe(expected);
  });

  it.each([
    ["a long number", "at 1767088000000 ok", "at •••0000 ok"],
    ["a number in groups", "saw 4111 1111 1111 1112", "saw •••1112"],
    ["a word that ends in a symbol", "filled hunter2! in field", "filled ••• in field"],
    ["a quoted word", "value 'Pa$$word1' rejected", "value '•••' rejected"],
    ["a word in JSON", '{"note":"x7#kQ/9z"}', '{"note":"•••"}'],
  ])("masks %s", (_, input, expected) => {
    expect(maskSecrets(input)).toBe(expected);
    expect(maskSecrets(expected)).toBe(expected);
  });

  it.each([..."/!$_&+-#*"])("masks what the generator made with a %s in front", (start) => {
    expect(maskSecrets(`saw ${start}x7QkT9zLwp2aBc here`)).toBe("saw ••• here");
    expect(maskSecrets(`saw '${start}correct-horse-battery'`)).toBe("saw '•••'");
  });

  it.each([
    "Lock reason=Timeout hasPassword=false item=Login",
    "Unlock with PIN: Enabled",
    "partition=Card mapping=3 shipping=4",
    '{"password":null,"error":{"code":404},"isPasswordless":false}',
    "HTTP failed code=500",
    "Sync failed! Try again? It took 0.123456789 s, id 5f0c5a1e-9b1d-4c55-8f0e-0123456789ab",
    "bitwarden.WrongPassword: decryption failed at step 3",
    "userId$ emitted, version 2026.11.0+4890, image/*, *.example.com, Foo#bar",
    "bob+shop@example.com https://example.com/a?b=c&state=d#e /assets/log.txt",
    "at AutofillService.fill (chrome-extension://abc/background.js:63:12)",
    "opened /assets/images/log1.txt in /accounts/revision-date from /vault-export",
    "field _binding, --verbose --no-daemon-mode, -> done -- ok",
    "sha256 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  ])("keeps %s", (text) => {
    expect(maskSecrets(text)).toBe(text);
  });
});
