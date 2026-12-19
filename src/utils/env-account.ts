import type { ImapAccount } from '../types/index.js';

/**
 * A whole account can come from the environment, with no `accounts.json` and
 * no setup wizard. This is how an MCP client that only fills in environment
 * variables (a connect form, a marketplace listing) configures the server.
 *
 *   IMAP_MCP_EMAIL        address, and the login unless IMAP_MCP_USERNAME is set
 *   IMAP_MCP_PASSWORD     password or app password, for IMAP and SMTP
 *   IMAP_MCP_IMAP_SERVER  host or host:port; port 993 uses TLS, any other port
 *                         a plain connection that upgrades with STARTTLS
 *   IMAP_MCP_SMTP_SERVER  optional; host or host:port; port 465 uses TLS, any
 *                         other port STARTTLS. Without it the account cannot send.
 *   IMAP_MCP_USERNAME     optional login, when it is not the address
 *   IMAP_MCP_ACCOUNT_NAME optional display name; default "Email"
 */
export const ENV_ACCOUNT_VARIABLES = {
  email: 'IMAP_MCP_EMAIL',
  password: 'IMAP_MCP_PASSWORD',
  imapServer: 'IMAP_MCP_IMAP_SERVER',
  smtpServer: 'IMAP_MCP_SMTP_SERVER',
  username: 'IMAP_MCP_USERNAME',
  name: 'IMAP_MCP_ACCOUNT_NAME',
} as const;

export const ENV_ACCOUNT_ID = 'env';

const DEFAULT_NAME = 'Email';
const IMAP_TLS_PORT = 993;
const SMTP_TLS_PORT = 465;
const HOST_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;

type Env = Record<string, string | undefined>;

function read(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/**
 * Parse "host" or "host:port". A scheme such as "imaps://" is accepted and
 * dropped, because people paste server addresses that way.
 */
export function parseServer(value: string, defaultPort: number, variable: string): { host: string; port: number } {
  const bare = value.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '');
  const match = /^([^:]+)(?::(\d+))?$/.exec(bare);
  const host = match?.[1] ?? '';
  if (!match || !HOST_PATTERN.test(host)) {
    throw new Error(`${variable} must be a server name such as mail.example.com or mail.example.com:993.`);
  }
  const port = match[2] === undefined ? defaultPort : Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${variable} has a port that is not between 1 and 65535.`);
  }
  return { host: host.toLowerCase(), port };
}

/**
 * Names of every variable this module reads, so the caller can remove them
 * from `process.env` once they are captured.
 */
export function envAccountVariableNames(): string[] {
  return Object.values(ENV_ACCOUNT_VARIABLES);
}

/**
 * Build the account from the environment. Returns `undefined` when none of the
 * account variables is set, so an existing `accounts.json` setup is untouched.
 * Throws a message that names the missing or malformed variable otherwise; the
 * message never contains the password.
 */
export function readEnvAccount(env: Env): ImapAccount | undefined {
  const email = read(env, ENV_ACCOUNT_VARIABLES.email);
  const password = env[ENV_ACCOUNT_VARIABLES.password] ?? '';
  const imapServer = read(env, ENV_ACCOUNT_VARIABLES.imapServer);
  const smtpServer = read(env, ENV_ACCOUNT_VARIABLES.smtpServer);
  const anySet = [email, password || undefined, imapServer, smtpServer].some((value) => value !== undefined);
  if (!anySet) return undefined;

  const missing = [
    [ENV_ACCOUNT_VARIABLES.email, email],
    [ENV_ACCOUNT_VARIABLES.password, password || undefined],
    [ENV_ACCOUNT_VARIABLES.imapServer, imapServer],
  ]
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(`The email account is set by environment variables, but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing.`);
  }
  if (!email!.includes('@')) {
    throw new Error(`${ENV_ACCOUNT_VARIABLES.email} must be an email address.`);
  }

  const imap = parseServer(imapServer!, IMAP_TLS_PORT, ENV_ACCOUNT_VARIABLES.imapServer);
  const account: ImapAccount = {
    id: ENV_ACCOUNT_ID,
    name: read(env, ENV_ACCOUNT_VARIABLES.name) ?? DEFAULT_NAME,
    host: imap.host,
    port: imap.port,
    tls: imap.port === IMAP_TLS_PORT,
    user: read(env, ENV_ACCOUNT_VARIABLES.username) ?? email!,
    password,
    email: email!,
  };

  if (smtpServer) {
    const smtp = parseServer(smtpServer, SMTP_TLS_PORT, ENV_ACCOUNT_VARIABLES.smtpServer);
    account.smtp = { host: smtp.host, port: smtp.port, secure: smtp.port === SMTP_TLS_PORT };
  }

  return account;
}
