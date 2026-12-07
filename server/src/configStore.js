import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execute, query, queryOne } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const LEGACY_CONFIG_PATH = path.join(DATA_DIR, 'config.json');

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
    walkingSpeedMpm: 75,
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

let cachedConfig = structuredClone(DEFAULT_CONFIG);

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

export async function initConfigStore() {
  const row = await queryOne('SELECT config_json FROM app_config WHERE id = 1');
  if (row?.config_json) {
    try {
      cachedConfig = deepMerge(DEFAULT_CONFIG, JSON.parse(row.config_json));
      return cachedConfig;
    } catch {
      cachedConfig = structuredClone(DEFAULT_CONFIG);
    }
  }

  // Auto-migrate legacy config.json into the database on first boot
  if (fs.existsSync(LEGACY_CONFIG_PATH)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_CONFIG_PATH, 'utf-8'));
      cachedConfig = deepMerge(DEFAULT_CONFIG, legacy);
    } catch {
      cachedConfig = structuredClone(DEFAULT_CONFIG);
    }
  }

  const nowIso = new Date().toISOString();
  await execute(
    `INSERT INTO app_config (id, config_json, updated_at)
     VALUES (1, $1, $2)
     ON CONFLICT (id) DO UPDATE SET
       config_json = EXCLUDED.config_json,
       updated_at = EXCLUDED.updated_at`,
    [JSON.stringify(cachedConfig), nowIso]
  );

  return cachedConfig;
}

export function loadConfig() {
  return structuredClone(cachedConfig);
}

export async function saveConfig(partial) {
  const current = loadConfig();
  const next = deepMerge(current, partial);

  if (partial?.ai) {
    if (
      partial.ai.apiKey === undefined ||
      (typeof partial.ai.apiKey === 'string' && partial.ai.apiKey.includes('****'))
    ) {
      next.ai.apiKey = current.ai.apiKey;
    }
  }
  if (partial?.amap) {
    if (
      partial.amap.webServiceKey === undefined ||
      (typeof partial.amap.webServiceKey === 'string' && partial.amap.webServiceKey.includes('****'))
    ) {
      next.amap.webServiceKey = current.amap.webServiceKey;
    }
    if (
      partial.amap.jsApiKey === undefined ||
      (typeof partial.amap.jsApiKey === 'string' && partial.amap.jsApiKey.includes('****'))
    ) {
      next.amap.jsApiKey = current.amap.jsApiKey;
    }
    if (
      partial.amap.jsSecurityCode === undefined ||
      (typeof partial.amap.jsSecurityCode === 'string' && partial.amap.jsSecurityCode.includes('****'))
    ) {
      next.amap.jsSecurityCode = current.amap.jsSecurityCode;
    }
  }

  next.updatedAt = new Date().toISOString();
  cachedConfig = next;

  await execute(
    `INSERT INTO app_config (id, config_json, updated_at)
     VALUES (1, $1, $2)
     ON CONFLICT (id) DO UPDATE SET
       config_json = EXCLUDED.config_json,
       updated_at = EXCLUDED.updated_at`,
    [JSON.stringify(next), next.updatedAt]
  );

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
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = new Date().toISOString();
  execute(
    `INSERT INTO system_logs (id, type, status, summary, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      id,
      String(entry?.type || ''),
      String(entry?.status || 'ok'),
      String(entry?.summary || ''),
      createdAt,
    ]
  ).catch(() => {});
}

export async function readLogs() {
  try {
    const rows = await query(
      'SELECT id, type, status, summary, created_at FROM system_logs ORDER BY created_at DESC LIMIT 60'
    );
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      status: r.status,
      summary: r.summary,
      timestamp: r.created_at,
    }));
  } catch {
    return [];
  }
}
