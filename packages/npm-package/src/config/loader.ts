import fs from 'node:fs';
import path from 'node:path';
import type { AntiSlopProjectConfig } from '@anti-slop/shared';

const CONFIG_FILENAMES = ['.antislop.json', 'antislop.config.json'];

/**
 * Load project configuration from an explicit path or by searching upward from startPath.
 */
export function loadProjectConfig(
  startPath: string,
  explicitConfigPath?: string
): { config: AntiSlopProjectConfig; configPath?: string } {
  if (explicitConfigPath) {
    const resolved = path.resolve(process.cwd(), explicitConfigPath);
    if (fs.existsSync(resolved)) {
      const parsed = JSON.parse(fs.readFileSync(resolved, 'utf-8')) as AntiSlopProjectConfig;
      return { config: parsed, configPath: resolved };
    }
    throw new Error(`AntiSlop config file not found: ${resolved}`);
  }

  let current = fs.existsSync(startPath) && fs.statSync(startPath).isFile()
    ? path.dirname(startPath)
    : startPath;

  for (let depth = 0; depth < 8; depth++) {
    for (const filename of CONFIG_FILENAMES) {
      const candidate = path.join(current, filename);
      if (fs.existsSync(candidate)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8')) as AntiSlopProjectConfig;
          return { config: parsed, configPath: candidate };
        } catch (err: any) {
          throw new Error(`Invalid JSON in ${candidate}: ${err?.message || err}`);
        }
      }
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return { config: {} };
}
