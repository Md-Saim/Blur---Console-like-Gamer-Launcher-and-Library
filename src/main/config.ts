import { app } from 'electron';
import path from 'path';
import fs from 'fs';

export interface BlurConfig {
  hasCompletedSetup: boolean;
  steamGridDbKey: string;
  cachedGames: any[];
  disableNavSound?: boolean;
  disableStartupSound?: boolean;
}

const DEFAULT_CONFIG: BlurConfig = {
  hasCompletedSetup: false,
  steamGridDbKey: '',
  cachedGames: [],
  disableNavSound: false,
  disableStartupSound: false
};

let cachedConfig: BlurConfig | null = null;

function getConfigPath(): string {
  // Use electron's userData path (e.g. AppData/Roaming/blur)
  return path.join(app.getPath('userData'), 'blur_config.json');
}

export function getConfig(): BlurConfig {
  if (cachedConfig) {
    return cachedConfig;
  }

  const configPath = getConfigPath();
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf8');
      cachedConfig = { ...DEFAULT_CONFIG, ...JSON.parse(data) };
    } else {
      cachedConfig = { ...DEFAULT_CONFIG };
      fs.writeFileSync(configPath, JSON.stringify(cachedConfig, null, 2), 'utf8');
    }
  } catch (error) {
    console.error('Failed to read config, returning defaults:', error);
    cachedConfig = { ...DEFAULT_CONFIG };
  }
  
  return cachedConfig;
}

export function setConfig(updates: Partial<BlurConfig>): BlurConfig {
  const current = getConfig();
  const updated = { ...current, ...updates };
  
  try {
    fs.writeFileSync(getConfigPath(), JSON.stringify(updated, null, 2), 'utf8');
    cachedConfig = updated;
  } catch (error) {
    console.error('Failed to save config:', error);
  }
  
  return updated;
}
