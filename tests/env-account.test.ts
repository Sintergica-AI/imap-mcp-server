import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('fs', async () => {
  const actual = await vi.importActual('fs');
  return {
    ...actual,
    promises: {
      readFile: vi.fn(),
      writeFile: vi.fn(),
      mkdir: vi.fn(),
      chmod: vi.fn(),
    },
    readFileSync: vi.fn(),
    writeFileSync: vi.fn(),
    mkdirSync: vi.fn(),
  };
});

import { promises as fs, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { AccountManager } from '../src/services/account-manager.js';
import { parseServer, readEnvAccount } from '../src/utils/env-account.js';

const base = {
  IMAP_MCP_EMAIL: 'agent@example.com',
  IMAP_MCP_PASSWORD: 'app-password',
  IMAP_MCP_IMAP_SERVER: 'imap.example.com',
  IMAP_MCP_SMTP_SERVER: 'smtp.example.com',
};

const VARIABLES = [
  'IMAP_MCP_EMAIL',
  'IMAP_MCP_PASSWORD',
  'IMAP_MCP_IMAP_SERVER',
  'IMAP_MCP_SMTP_SERVER',
  'IMAP_MCP_USERNAME',
  'IMAP_MCP_ACCOUNT_NAME',
];

describe('readEnvAccount', () => {
  it('returns nothing when no account variable is set', () => {
    expect(readEnvAccount({})).toBeUndefined();
    expect(readEnvAccount({ IMAP_MCP_EMAIL: '  ' })).toBeUndefined();
  });

  it('builds a TLS account with default ports', () => {
    const account = readEnvAccount(base)!;
    expect(account).toMatchObject({
      id: 'env',
      name: 'Email',
      host: 'imap.example.com',
      port: 993,
      tls: true,
      user: 'agent@example.com',
      email: 'agent@example.com',
      password: 'app-password',
      smtp: { host: 'smtp.example.com', port: 465, secure: true },
    });
  });

  it('uses STARTTLS on other ports', () => {
    const account = readEnvAccount({
      ...base,
      IMAP_MCP_IMAP_SERVER: 'imap.example.com:143',
      IMAP_MCP_SMTP_SERVER: 'smtp.example.com:587',
    })!;
    expect(account.port).toBe(143);
    expect(account.tls).toBe(false);
    expect(account.smtp).toMatchObject({ port: 587, secure: false });
  });

  it('accepts a pasted scheme and a separate login and name', () => {
    const account = readEnvAccount({
      ...base,
      IMAP_MCP_IMAP_SERVER: 'imaps://IMAP.Example.com/',
      IMAP_MCP_USERNAME: 'agent',
      IMAP_MCP_ACCOUNT_NAME: 'Soporte',
    })!;
    expect(account.host).toBe('imap.example.com');
    expect(account.user).toBe('agent');
    expect(account.name).toBe('Soporte');
  });

  it('leaves SMTP out when no SMTP server is given', () => {
    const { IMAP_MCP_SMTP_SERVER: _smtp, ...rest } = base;
    expect(readEnvAccount(rest)!.smtp).toBeUndefined();
  });

  it('names every missing variable and never the password', () => {
    const run = () => readEnvAccount({ IMAP_MCP_PASSWORD: 'app-password' });
    expect(run).toThrow(/IMAP_MCP_EMAIL, IMAP_MCP_IMAP_SERVER are missing/);
    try {
      run();
    } catch (error) {
      expect((error as Error).message).not.toContain('app-password');
    }
  });

  it('refuses an address without @ and a malformed server', () => {
    expect(() => readEnvAccount({ ...base, IMAP_MCP_EMAIL: 'agent' })).toThrow(/IMAP_MCP_EMAIL/);
    expect(() => readEnvAccount({ ...base, IMAP_MCP_IMAP_SERVER: 'imap example' })).toThrow(/IMAP_MCP_IMAP_SERVER/);
    expect(() => readEnvAccount({ ...base, IMAP_MCP_SMTP_SERVER: 'smtp.example.com:99999' })).toThrow(/IMAP_MCP_SMTP_SERVER/);
  });
});

describe('parseServer', () => {
  it('keeps an explicit port', () => {
    expect(parseServer('mail.example.com:2993', 993, 'X')).toEqual({ host: 'mail.example.com', port: 2993 });
  });
});

describe('AccountManager with an env account', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(process.env, base);
  });

  afterEach(() => {
    for (const name of VARIABLES) delete process.env[name];
  });

  it('serves only the env account and never touches ~/.imap-mcp', () => {
    const manager = new AccountManager();
    expect(manager.isEnvAccountMode()).toBe(true);
    expect(manager.getAllAccounts()).toHaveLength(1);
    expect(manager.getAccount('env')).toMatchObject({ user: 'agent@example.com', password: 'app-password' });
    expect(manager.resolveAccountId()).toBe('env');
    expect(readFileSync).not.toHaveBeenCalled();
    expect(writeFileSync).not.toHaveBeenCalled();
    expect(mkdirSync).not.toHaveBeenCalled();
  });

  it('removes the variables from the process environment', () => {
    new AccountManager();
    for (const name of VARIABLES) expect(process.env[name]).toBeUndefined();
  });

  it('refuses to add, change or remove accounts', async () => {
    const manager = new AccountManager();
    await expect(manager.addAccount({ name: 'x', host: 'h', port: 993, user: 'u', password: 'p', tls: true }))
      .rejects.toThrow(/environment variables/);
    await expect(manager.updateAccount('env', { name: 'y' })).rejects.toThrow(/environment variables/);
    await expect(manager.removeAccount('env')).rejects.toThrow(/environment variables/);
    expect(fs.writeFile).not.toHaveBeenCalled();
  });
});
