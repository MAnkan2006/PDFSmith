import fs from 'fs';
import path from 'path';

function fileExists(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function findOnPath(names) {
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];

  for (const name of names) {
    for (const dir of dirs) {
      for (const ext of exts) {
        const candidate = path.join(dir, name.endsWith(ext) ? name : `${name}${ext}`);
        if (fileExists(candidate)) return candidate;
      }
    }
  }
  return null;
}

/**
 * Resolve a CLI binary across env override, PATH, and standard Windows install folders.
 */
export function resolveBinary({ envVar, names, winSearchDirs = [] }) {
  const override = process.env[envVar];
  if (override && override.trim()) {
    return override.trim();
  }

  const fromPath = findOnPath(names);
  if (fromPath) return fromPath;

  if (process.platform === 'win32') {
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
    for (const root of roots) {
      for (const { baseDir, prefix, binSubDir = 'bin' } of winSearchDirs) {
        const parent = baseDir ? path.join(root, baseDir) : root;
        let entries = [];
        try {
          entries = fs
            .readdirSync(parent, { withFileTypes: true })
            .filter((d) => d.isDirectory() && d.name.toLowerCase().startsWith(prefix))
            .map((d) => d.name)
            .sort()
            .reverse();
        } catch {
          continue;
        }

        for (const folder of entries) {
          for (const name of names) {
            const exeName = name.endsWith('.exe') ? name : `${name}.exe`;
            const candidate = path.join(parent, folder, binSubDir, exeName);
            if (fileExists(candidate)) return candidate;
          }
        }
      }
    }
  }

  return names[0];
}
