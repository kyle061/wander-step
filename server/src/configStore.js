import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const LOGS_PATH = path.join(DATA_DIR, 'logs.json');

export const AI_PRESETS = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  qwen: {
    label: '通义千问 (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  gemini: {
    label: 'Google Gemini (OpenAI 兼容)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
  },
  custom: {
    label: '自定义 OpenAI 兼容接口',
    baseUrl: '',
    defaultModel: '',
  },
};

const DEFAULT_CONFIG = {
  ai: {
    provider: 'deepseek',
    baseUrl: AI_PRESETS.deepseek.baseUrl,
    apiKey: '',
    model: AI_PRESETS.deepseek.defaultModel,
    temperature: 0.7,
    systemPromptExtra: '',
  },
  amap: {
    webServiceKey: '',
    jsApiKey: '',
    jsSecurityCode: '',
    defaultRadiusMeters: 5000,
  },
  planner: {
    defaultStrideCm: 72,
    walkingSpeedMpm: 75, // meters per minute
    intensityProfiles: {
      high: {
        label: '特种兵高强度',
        stopsMin: 6,
        stopsMax: 8,
        targetSteps: '18,000 - 25,000 步',
        exploreStepMultiplier: 1.35,
      },
      balanced: {
        label: '经典平衡游',
        stopsMin: 4,
        stopsMax: 5,
        targetSteps: '10,000 - 14,000 步',
        exploreStepMultiplier: 1.15,
      },
      relaxed: {
        label: '轻松慢漫游',
        stopsMin: 3,
        stopsMax: 4,
        targetSteps: '5,000 - 8,500 步',
        exploreStepMultiplier: 1.0,
      },
      foodie: {
        label: '必吃美食专享',
        stopsMin: 4,
        stopsMax: 6,
        targetSteps: '7,000 - 11,500 步',
        exploreStepMultiplier: 1.05,
      },
    },
  },
  updatedAt: null,
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function deepMerge(target, source) {
  const result = { ...target };
  for (const key of Object.keys(source || {})) {
    if (
      source[key] &&
      typeof source[key] === 'object' &&
      !Array.isArray(source[key]) &&
      target[key] &&
      typeof target[key] === 'object'
    ) {
      result[key] = deepMerge(target[key], source[key]);
    } else if (source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result;
}

export function maskSecret(secret) {
  if (!secret || typeof secret !== 'string') return '';
  if (secret.length <= 8) return '*'.repeat(secret.length);
  return `${secret.slice(0, 4)}${'*'.repeat(Math.min(16, secret.length - 8))}${secret.slice(-4)}`;
}

export function loadConfig() {
  ensureDataDir();
  if (!fs.existsSync(CONFIG_PATH)) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf-8');
    return structuredClone(DEFAULT_CONFIG);
  }
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return deepMerge(DEFAULT_CONFIG, parsed);
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(partial) {
  ensureDataDir();
  const current = loadConfig();

  // Preserve existing secrets if client sends masked value or empty string when not clearing
  const next = deepMerge(current, partial);

  if (partial?.ai) {
    if (partial.ai.apiKey === undefined || (typeof partial.ai.apiKey === 'string' && partial.ai.apiKey.includes('****'))) {
      next.ai.apiKey = current.ai.apiKey;
    }
  }
  if (partial?.amap) {
    if (partial.amap.webServiceKey === undefined || (typeof partial.amap.webServiceKey === 'string' && partial.amap.webServiceKey.includes('****'))) {
      next.amap.webServiceKey = current.amap.webServiceKey;
    }
    if (partial.amap.jsApiKey === undefined || (typeof partial.amap.jsApiKey === 'string' && partial.amap.jsApiKey.includes('****'))) {
      next.amap.jsApiKey = current.amap.jsApiKey;
    }
    if (partial.amap.jsSecurityCode === undefined || (typeof partial.amap.jsSecurityCode === 'string' && partial.amap.jsSecurityCode.includes('****'))) {
      next.amap.jsSecurityCode = current.amap.jsSecurityCode;
    }
  }

  next.updatedAt = new Date().toISOString();
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

export function getPublicAdminConfig() {
  const cfg = loadConfig();
  return {
    ai: {
      provider: cfg.ai.provider,
      baseUrl: cfg.ai.baseUrl,
      apiKeyMasked: maskSecret(cfg.ai.apiKey),
      hasApiKey: Boolean(cfg.ai.apiKey),
      model: cfg.ai.model,
      temperature: cfg.ai.temperature,
      systemPromptExtra: cfg.ai.systemPromptExtra,
    },
    amap: {
      webServiceKeyMasked: maskSecret(cfg.amap.webServiceKey),
      hasWebServiceKey: Boolean(cfg.amap.webServiceKey),
      jsApiKeyMasked: maskSecret(cfg.amap.jsApiKey),
      hasJsApiKey: Boolean(cfg.amap.jsApiKey),
      jsSecurityCodeMasked: maskSecret(cfg.amap.jsSecurityCode),
      hasJsSecurityCode: Boolean(cfg.amap.jsSecurityCode),
      defaultRadiusMeters: cfg.amap.defaultRadiusMeters,
    },
    planner: cfg.planner,
    presets: AI_PRESETS,
    updatedAt: cfg.updatedAt,
  };
}

export function appendLog(entry) {
  ensureDataDir();
  let logs = [];
  try {
    if (fs.existsSync(LOGS_PATH)) {
      logs = JSON.parse(fs.readFileSync(LOGS_PATH, 'utf-8'));
    }
  } catch {
    logs = [];
  }
  logs.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  logs = logs.slice(0, 60);
  fs.writeFileSync(LOGS_PATH, JSON.stringify(logs, null, 2), 'utf-8');
}

export function readLogs() {
  ensureDataDir();
  try {
    if (fs.existsSync(LOGS_PATH)) {
      return JSON.parse(fs.readFileSync(LOGS_PATH, 'utf-8'));
    }
  } catch {
    return [];
  }
  return [];
}
