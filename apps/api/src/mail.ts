import nodemailer from "nodemailer";

export type MailConfig = {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
  mailFrom: string;
};

export type OutboundMail = {
  from: string;
  to: string;
  subject: string;
  text: string;
};

export type MailSender = (message: OutboundMail) => Promise<void>;

const mailSetupMessage = "Add SMTP_HOST, SMTP_USER, SMTP_PASSWORD and MAIL_FROM in .env to send these emails.";

export function mailConfigurationError(mail: MailConfig): string | null {
  if (mail.smtpHost && mail.smtpUser && mail.smtpPassword && mail.mailFrom) {
    return null;
  }
  return mailSetupMessage;
}

export function formatFrom(address: string): string {
  const trimmed = address.trim();
  if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(trimmed)) {
    return "TheFork Brand Guidelines Hub <" + trimmed + ">";
  }
  throw new Error("MAIL_FROM must be an email address.");
}

export function spanishDay(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1)));
}

export function shareMail(input: { from: string; to: string; name: string; url: string; expiresOn: string }): OutboundMail {
  const name = input.name.replace(/[\r\n]+/g, " ").trim();
  return {
    from: input.from,
    to: input.to,
    subject: name + " is ready for you",
    text: [
      "Hola,",
      "",
      "Te hemos compartido una versión simplificada del Brand Hub de TheFork: " + name + ".",
      "",
      "Ábrela aquí:",
      input.url,
      "",
      "El enlace funciona hasta el " + spanishDay(input.expiresOn) + ".",
      "",
      "TheFork Brand Guidelines Hub",
    ].join("\n"),
  };
}

export function emailsToNotify(
  previous: { email: string; userId: string | null }[],
  next: { email: string; userId: string | null }[],
): string[] {
  const before = new Set(previous.map((item) => item.email.toLowerCase()));
  const targets: string[] = [];
  for (const recipient of next) {
    if (recipient.userId) {
      continue;
    }
    const email = recipient.email.toLowerCase();
    if (before.has(email) || targets.includes(email)) {
      continue;
    }
    targets.push(email);
  }
  return targets;
}

export function shareOrigin(originHeader: string | string[] | undefined, webOrigin: string): string {
  const raw = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  if (raw && allowedShareOrigin(raw, webOrigin)) {
    return raw.replace(/\/$/, "");
  }
  return webOrigin.replace(/\/$/, "");
}

function allowedShareOrigin(value: string, webOrigin: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.origin === new URL(webOrigin).origin) {
    return true;
  }
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return true;
  }
  return url.protocol === "https:" && url.hostname.endsWith(".trycloudflare.com");
}

export function createMailer(mail: MailConfig): MailSender {
  return async (message) => {
    const problem = mailConfigurationError(mail);
    if (problem) {
      throw new Error(problem);
    }
    const transport = nodemailer.createTransport({
      host: mail.smtpHost,
      port: mail.smtpPort,
      secure: mail.smtpPort === 465,
      auth: { user: mail.smtpUser, pass: mail.smtpPassword },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await transport.sendMail(message);
  };
}
