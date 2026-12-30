/** What stands in for a masked value. */
export const MASK = "•••";

const MIN_CARD_DIGITS = 14;
const MAX_CARD_DIGITS = 19;
const VISIBLE_CARD_DIGITS = 4;

/**
 * The names the clients, the Bitwarden server and import files give to values that are secret,
 * in any letter case.
 */
const SECRET_NAME =
  "(?:" +
  [
    String.raw`\w*(?:password|passwd|passphrase|passcode)(?:\w*hash|hint|input|value|text)?`,
    String.raw`\w*secret(?:_?key)?`,
    String.raw`\w*token`,
    // Not every name ending in "pin": "mapping" and "shipping" don't, but "spin" does.
    String.raw`(?:\w*_)?pin(?:input)?|(?:user|unlock|encrypted|protected|new|old|current|confirm)pin`,
    String.raw`\w*totp(?:_?key|_?code)?|\w*otp`,
    String.raw`\w*(?:cvv|cvc)2?|\w*security_?code`,
    String.raw`\w*(?:verification|access|auth|authorization)_?(?:code|number)`,
    String.raw`\w*(?:api|private|signing|master|user|symmetric|asymmetrical)_?key\d?(?:b64)?`,
    String.raw`\w*(?:encryption|password)_?key(?:b64)?`,
    String.raw`ssn|passport_?number|licen[sc]e_?number`,
  ].join("|") +
  ")";

const PASSWORD_NAME = String.raw`\w*(?:password|passwd|passphrase|passcode)`;

/** Values that say something about a secret without giving it away, or are masked already. */
const HARMLESS_VALUE = String.raw`(?!(?:true|false|null|undefined|enabled|disabled|${MASK})?(?:[\s,;)&\]}]|$))`;

/** Where an unquoted value ends: before the next name, a closing parenthesis or the line's end. */
const NEXT_FIELD = String.raw`(?=[,;]?\s+[\w.]+\s?=|&[\w.]+=|\)+(?:[,\]]|\s+\w|$)|$)`;

/** A string, a number, or an array or object that holds no other object. */
const JSON_VALUE = String.raw`(?:"(?:[^"\\]|\\.)*"?|-?\d[\d.]*|\[[^\[\]{}]*\]?|\{[^{}]*\}?)`;

/** Each pattern that finds a secret, with what replaces it. */
const SECRET_RULES: [RegExp, string][] = [
  // PEM private keys.
  [
    new RegExp(
      String.raw`(-----BEGIN [A-Z ]*PRIVATE KEY-----)(?!${MASK})[^]*?(?:-----END [A-Z ]*-----|$)`,
      "g",
    ),
    `$1${MASK}`,
  ],
  // Authenticator keys.
  [/\b(otpauth(?:-migration)?|steam):\/\/[^\s"]+/gi, `$1://${MASK}`],
  // The password in a URL's sign-in details.
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"]+:)[^\s/@"]+@/gi, `$1${MASK}@`],
  // Anything Bitwarden encrypted, such as "2.<iv>|<data>|<mac>".
  [/\b\d\.[A-Za-z0-9+/]{16,}={0,2}(?:\|[A-Za-z0-9+/]*={0,2})*/g, MASK],
  // JSON web tokens.
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, MASK],
  // JSON.
  [new RegExp(String.raw`("${SECRET_NAME}"\s*:\s*)${JSON_VALUE}`, "gi"), `$1"${MASK}"`],
  // A card's security code, which Bitwarden calls just "code".
  [/("code"\s*:\s*)"\d{3,4}"/gi, `$1"${MASK}"`],
  // One-time codes.
  [/(\bcode=)\d{6,8}\b/gi, `$1${MASK}`],
  // Hidden custom fields, whichever comes first.
  [/("value"\s*:\s*)"(?:[^"\\]|\\.)*"(?=\s*,[^{}]*?"type"\s*:\s*1\b)/gi, `$1"${MASK}"`],
  [/("type"\s*:\s*1\s*,[^{}]*?"value"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, `$1"${MASK}"`],
  // URL parameters, including sign-in codes.
  [new RegExp(String.raw`([?&](?:${SECRET_NAME}|code)=)[^&\s#"]+`, "gi"), `$1${MASK}`],
  // "password=… other=…", as the SDK writes it.
  [
    new RegExp(String.raw`\b(${SECRET_NAME}\s?=\s?)${HARMLESS_VALUE}.*?${NEXT_FIELD}`, "gim"),
    `$1${MASK}`,
  ],
  // A password in plain text, which can have spaces.
  [
    new RegExp(
      String.raw`(?<![\w.$])(${PASSWORD_NAME}\s?:\s?)${HARMLESS_VALUE}[^\s"{\[][^\n"}]*?(?=,\s|["}]|$)`,
      "gim",
    ),
    `$1${MASK}`,
  ],
  // Plain text. A name after a "." is part of an error's name, whose message is kept.
  [
    new RegExp(
      String.raw`(?<![\w.$])(${SECRET_NAME}\s?:\s?)${HARMLESS_VALUE}[^\s,"{\[][^\s,}]*`,
      "gim",
    ),
    `$1${MASK}`,
  ],
  [/\b((?:Proxy-)?Authorization|(?:Set-)?Cookie)(\s?:\s?).+$/gim, `$1$2${MASK}`],
];

/** Long runs, which look like an unencrypted key or a password hash if {@link isKeyLike}. */
const LONG_RUN = /(?<![A-Za-z0-9+/_-])(?:[A-Za-z0-9+/]{40,}={0,2}|[A-Za-z0-9_-]{40,}={0,2})/g;

const CARD_LIKE = /(?<![\w.-])[2-6]\d{3}(?:[ -]?\d){10,15}(?![\w-])/g;

/** Any other long number, in one piece or in groups of four. Decimals are left alone. */
const LONG_NUMBER = /(?<![\w.])(?:\d{9,}|\d{4}([ -])\d{4}\1\d{4}\1\d{1,7})(?!\w)/g;

/**
 * Finds words that could be a password. The first group is what to keep whole: web addresses,
 * the lines of a stack trace and email addresses.
 */
const WORD =
  /(\b[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s"]+|\bat [\w$.<>/ -]+\([^)\n]*\)|[\w.%+-]+@[\w-]+(?:\.[\w-]+)+)|[^\s"'`,;:=()[\]{}<>•]{6,}/g;

/**
 * Symbols that are common in passwords and rare in what the extension logs. A slash isn't one,
 * because file paths and content types have it.
 */
const PASSWORD_SYMBOL = /[!$%^&*#+~?|]/;

/** Words with one of those symbols that aren't passwords: names in code, versions, wildcards. */
const CODE_WORD =
  /^(?:(?:[a-z_]\w*\.)+[\w.$-]+|[a-z]\w+\$|[A-Z]\w+#\w+|\d+(?:\.\d+)+\+\w+|\w+\/\*|\*\.[\w.-]+)$/;

/**
 * A generated password or passphrase that starts with a "/", "_" or "-" the user chose in the
 * generator. The other characters on offer are in {@link PASSWORD_SYMBOL}. Passwords need a letter
 * and a digit, and passphrases at least three words, to tell them from paths and names in code.
 */
const GENERATED_WORD =
  /^[/_-](?:(?=\D*\d)(?=[^A-Za-z]*[A-Za-z])[A-Za-z0-9@]{7,}|[A-Za-z]+\d?(?:([_.-])[A-Za-z]+\d?)(?:\1[A-Za-z]+\d?)+)$/;

const NAMED_CARD_NUMBER = /(\b(?:card_?)?number"?\s*[=:]\s*"?)(\d(?:[ -]?\d){11,18})(?!\d)/gi;

/**
 * Hides what is clearly a password, PIN, token, key or card security code in `text`, and all but
 * the last four digits of long numbers. A word with a symbol that passwords often have is hidden
 * too, unless it is clearly code, and so is one that looks like it came from the generator with a
 * start character. Everything else is kept, so a bug report stays useful.
 *
 * This finds secrets by their name or their shape, so it can miss one that has neither. The
 * Android app has the same rules, in `BugReportMask.kt`.
 */
export function maskSecrets(text: string): string {
  return SECRET_RULES.reduce(
    (masked, [pattern, replacement]) => masked.replace(pattern, replacement),
    text,
  )
    .replace(NAMED_CARD_NUMBER, (_, name, number) => name + maskCardNumber(number))
    .replace(CARD_LIKE, (match) => (isCardNumber(match) ? maskCardNumber(match) : match))
    .replace(LONG_NUMBER, (match) => maskCardNumber(match))
    .replace(LONG_RUN, (match) => (isKeyLike(match) ? MASK : match))
    .replace(WORD, (match, kept) => (kept == null && isPasswordLike(match) ? MASK : match));
}

/** Whether a word has a password's symbols, other than the "!" or "?" that ends a sentence. */
function isPasswordLike(match: string): boolean {
  if (GENERATED_WORD.test(match.replace(/[!?.]+$/, ""))) {
    return true;
  }
  const word = /\d/.test(match) ? match : match.replace(/[!?.]+$/, "");
  return PASSWORD_SYMBOL.test(word) && /[\p{L}\d]/u.test(word) && !CODE_WORD.test(word);
}

/** Names and hexadecimal fingerprints lack upper case, lower case or a digit. */
function isKeyLike(run: string): boolean {
  return /[A-Z]/.test(run) && /[a-z]/.test(run) && /\d/.test(run);
}

function maskCardNumber(number: string): string {
  return MASK + number.replace(/\D/g, "").slice(-VISIBLE_CARD_DIGITS);
}

/**
 * Whether this has a card number's length and check digit (the Luhn algorithm), so that numbers
 * grouped in some other way are left alone.
 */
function isCardNumber(number: string): boolean {
  const digits = number.replace(/\D/g, "").split("").map(Number).reverse();
  if (digits.length < MIN_CARD_DIGITS || digits.length > MAX_CARD_DIGITS) {
    return false;
  }
  const sum = digits
    .map((digit, index) => (index % 2 === 0 ? digit : digit * 2))
    .reduce((total, value) => total + (value > 9 ? value - 9 : value), 0);
  return sum % 10 === 0;
}
