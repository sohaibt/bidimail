# bidimail

A bidi linter for Arabic email. It catches broken Arabic and mixed-direction text in transactional email (`.html` templates and `.eml` files) before the email ships, as a local CLI or a GitHub Action.

Arabic email mixes in OTPs, order IDs, prices, URLs and Latin product names. Without isolation they reorder: an OTP shows up reversed, `SAR 120` lands on the wrong side, a URL swallows the punctuation after it, and Outlook mangles nested LTR-in-RTL blocks. bidimail finds these problems with static checks, with no browser, and gives CI exit codes.

## Install

```sh
npm install github:sohaibt/bidimail
```

Or run it without installing: `npx github:sohaibt/bidimail check emails/*.html`. Not on npm yet. Needs Node 22 or newer.

## Usage

```sh
bidimail check <files or globs...> [--json | --format text|json|github] [--fixtures] [--config path] [--fix]
```

```text
$ bidimail check examples/otp-bad.eml
examples/otp-bad.eml:3   error    subject-not-encoded   Subject has raw 8-bit text; encode it as an RFC 2047 encoded-word (=?UTF-8?B?...?=)
examples/otp-bad.eml:11  error    text-html-parity      “https://example.com/verify” is in the HTML part but not in the plain-text part
examples/otp-bad.eml:18  error    ltr-align-in-rtl      <td> has hard-coded text-align:left inside an RTL block; use right/start
examples/otp-bad.eml:19  error    unisolated-token      Unisolated otp "482917" in Arabic text: wrap it in <bdi> or dir="ltr", or add &lrm; marks
...
```

- Exit code `0` means no errors (warnings are allowed), `1` means at least one error, and `2` means a usage or file problem.
- `--json` prints `files`, `errors`, `warnings` and a `findings` list (`file`, `line`, `severity`, `rule`, `message`).
- `--format github` prints workflow annotations, so findings show up inline on the PR.
- `--fixtures` checks each template three times, once per value set (MSA, Gulf and Egyptian), with each `{{placeholder}}` replaced by a realistic value. The sets cover Arabic names, Arabic-Indic and Western digits, SAR/AED/EGP prices, OTPs, order IDs, phones and URLs. A template that looks clean while it still has `{{order_id}}` in it can break once a real `ORD-2026-0042` goes in. The value is picked from the placeholder's name: `otp`/`code`, `order`/`invoice`, `total`/`amount`, `phone`, `url`/`link`, `email`, `product`/`plan`, `name`.
- `.bidimailrc.json` in the current folder, or `--config path`, can set a rule to `off`, `warn`/`warning`, or `error`. Invalid config exits `2`.
- `--fix` rewrites `.html`/`.htm` files only: it wraps unisolated tokens in `<bdi>` and adds `dir="rtl"` on `html`, `body`, or the root table. It never edits `.eml` files, and it cannot be combined with `--fixtures`.

Templates from React Email, MJML or Maizzle have to be compiled to HTML first. Then pass the HTML files to bidimail.

### GitHub Action

```yaml
- uses: actions/checkout@v7
- uses: sohaibt/bidimail@main
  with:
    files: emails/**/*.html emails/**/*.eml
    fixtures: true
```

### Library

```js
import { checkHtml, checkEml, fixHtml, loadConfig, applyConfig } from 'bidimail';
const findings = applyConfig(checkHtml(html), loadConfig()); // [{ line, severity, rule, message }]
const fixed = fixHtml(html); // { html, changed, fixes }
```

## Rules

| Rule | Severity | What it catches |
| --- | --- | --- |
| `missing-rtl-root` | error | Arabic text with no `dir="rtl"` ancestor (set it on `html`, `body` or the root table). `lang="ar"` alone does not set the direction. |
| `missing-lang-ar` | warning | Arabic text with no `lang="ar"` ancestor. |
| `ltr-align-in-rtl` | error | `text-align:left`, `float:left` or `align="left"` inside an RTL block. |
| `nested-ltr-rtl-ltr` | error | An LTR block inside an RTL block inside an explicit LTR block, which Outlook breaks. Inline isolates such as `<bdi>` are fine. |
| `unisolated-token` | error / warning | An OTP, order ID, SAR/AED/EGP price, phone number, URL or email inside Arabic text without `<bdi>`, `dir`, `unicode-bidi:isolate` or LRM/RLM marks. Latin words get a warning. |
| `eml-charset` | error | A text part that is not `charset=utf-8`. |
| `subject-not-encoded` | error | A raw 8-bit subject (not RFC 2047 encoded). |
| `subject-bidi-edge` | warning | An Arabic subject that starts with a Latin or number token, or ends with punctuation. |
| `missing-text-part` | error | No `text/plain` part. |
| `text-html-parity` | error | An OTP, amount, order ID or link in one part that is missing from the other. Digits and spacing are normalized, so `٤٨٢ ٩١٧` = `482917`. |

## How it is different

Other email linters (Emailens, @email-lint/core, the Email HTML Validator Action) check CSS support against Can I Email data and accessibility. None of them check text direction. Browser tools such as RTL Email Preview need a manual look. bidimail is a deterministic CI gate with Arabic and mixed-script rules and realistic Arabic fixtures. It is a companion to [rtlgate](https://github.com/sohaibt/rtlgate), which does the same job for web UI.

## License

MIT
