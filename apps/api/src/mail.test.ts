import assert from "node:assert/strict";
import test from "node:test";
import {
  emailsToNotify,
  formatFrom,
  mailConfigurationError,
  shareMail,
  shareOrigin,
  spanishDay,
} from "./mail.ts";

test("a new outside email is the only one that gets the message", () => {
  const targets = emailsToNotify(
    [{ email: "kept@client.com", userId: null }],
    [
      { email: "kept@client.com", userId: null },
      { email: "new@client.com", userId: null },
      { email: "member@thefork.brand", userId: "user-1" },
    ],
  );
  assert.deepEqual(targets, ["new@client.com"]);
});

test("the share message uses the approved wording and a public link", () => {
  assert.equal(spanishDay("2026-12-30"), "30 de diciembre de 2026");
  const message = shareMail({
    from: formatFrom("hub@example.com"),
    to: "new@client.com",
    name: "ES - Logo version",
    url: "https://demo.trycloudflare.com/share/token",
    expiresOn: "2026-12-30",
  });
  assert.equal(message.from, "TheFork Brand Guidelines Hub <hub@example.com>");
  assert.equal(message.subject, "ES - Logo version is ready for you");
  assert.equal(message.text, [
    "Hola,",
    "",
    "Te hemos compartido una versión simplificada del Brand Hub de TheFork: ES - Logo version.",
    "",
    "Ábrela aquí:",
    "https://demo.trycloudflare.com/share/token",
    "",
    "El enlace funciona hasta el 30 de diciembre de 2026.",
    "",
    "TheFork Brand Guidelines Hub",
  ].join("\n"));
  assert.equal(shareOrigin("https://demo.trycloudflare.com", "http://127.0.0.1:5173"), "https://demo.trycloudflare.com");
  assert.equal(shareOrigin("https://evil.example", "http://127.0.0.1:5173"), "http://127.0.0.1:5173");
  assert.match(mailConfigurationError({
    smtpHost: "",
    smtpPort: 587,
    smtpUser: "",
    smtpPassword: "",
    mailFrom: "",
  }) ?? "", /SMTP_HOST/);
});
