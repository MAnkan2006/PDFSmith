import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { TEMP_DIR, safeUnlink } from '../middleware/cleanup.js';
import { resolveBinary } from './resolveBin.js';

const execFileAsync = promisify(execFile);

function getQpdfBinary() {
  return resolveBinary({
    envVar: 'QPDF_BIN',
    names: ['qpdf'],
    winSearchDirs: [{ baseDir: '', prefix: 'qpdf', binSubDir: 'bin' }],
  });
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    const err = new Error('Password is required.');
    err.status = 400;
    throw err;
  }
  if (password.length > 256 || /[\r\n\0]/.test(password)) {
    const err = new Error('Password contains unsupported control characters or exceeds 256 characters.');
    err.status = 400;
    throw err;
  }
}

/**
 * Run qpdf using a temporary 0600 @argfile so passwords never appear in process cmdline args.
 */
async function runQpdfWithArgFile(args) {
  const argFilePath = path.join(TEMP_DIR, `qpdf-${crypto.randomUUID()}.args`);
  await fs.promises.writeFile(argFilePath, args.join('\n'), {
    encoding: 'utf8',
    mode: 0o600,
  });

  try {
    await execFileAsync(getQpdfBinary(), [`@${argFilePath}`], {
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
    });
  } finally {
    await safeUnlink(argFilePath);
  }
}

export async function encrypt(inPath, outPath, password) {
  validatePassword(password);
  await runQpdfWithArgFile([
    '--encrypt',
    password,
    password,
    '256',
    '--',
    inPath,
    outPath,
  ]);
}

export async function decrypt(inPath, outPath, password) {
  validatePassword(password);
  try {
    await runQpdfWithArgFile([
      `--password=${password}`,
      '--decrypt',
      '--',
      inPath,
      outPath,
    ]);
  } catch (err) {
    const stderr = (err?.stderr || err?.message || '').toLowerCase();
    if (stderr.includes('invalid password') || stderr.includes('incorrect password')) {
      const badPw = new Error('Incorrect password.');
      badPw.status = 400;
      throw badPw;
    }
    throw err;
  }
}
