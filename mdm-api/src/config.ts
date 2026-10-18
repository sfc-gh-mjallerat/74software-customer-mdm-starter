import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DemoConfig {
  id: string;
  name: string;
  fullName: string;
  tagline: string;
  industry: string;
  domain: string;
  logo: string;
  palette: {
    primary: string;
    primaryLight: string;
    primaryDark: string;
    secondary: string;
    secondaryLight: string;
    secondaryDark: string;
    accent: string;
  };
  darkBackground: {
    default: string;
    paper: string;
    card: string;
    sidebarGradient: string;
  };
  lightBackground: {
    sidebarGradient: string;
  };
  users: Array<{
    email: string;
    display_name: string;
    role: string;
    country_scope: string[] | null;
    sf_role: string;
    approval_role?: 'FINANCE' | 'SALES' | 'ALL' | null;
  }>;
  defaultUser: string;
  llmContext: string;
  snowflake: {
    database: string;
    mirrorDatabase: string;
    postgresInstance: string;
    agent: string;
    semanticView: string;
    warehouse: string;
  };
  imageCdn: {
    pattern: string;
    fallback: string;
  };
  hierarchyRoots: {
    productCatalog: string;
    customerTree: string;
  };
  notifications: Array<{
    text: string;
    type: string;
    time: string;
    path: string;
  }>;
}

let _config: DemoConfig | null = null;

export function loadConfig(): DemoConfig {
  if (_config) return _config;

  const customer = process.env.DEMO_CUSTOMER || 'neutral';
  // Look for config relative to project root (mdm-api is one level down)
  const candidates = [
    path.resolve(__dirname, '..', '..', 'data', customer, 'config.json'),
    path.resolve(__dirname, '..', 'data', customer, 'config.json'),
    path.resolve(process.cwd(), 'data', customer, 'config.json'),
    path.resolve(process.cwd(), '..', 'data', customer, 'config.json'),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      _config = JSON.parse(fs.readFileSync(p, 'utf-8')) as DemoConfig;
      console.log(`Loaded demo config: ${customer} from ${p}`);
      return _config;
    }
  }

  throw new Error(`Demo config not found for customer "${customer}". Tried:\n${candidates.join('\n')}`);
}

// Re-export for convenience
export const config = new Proxy({} as DemoConfig, {
  get(_target, prop) {
    return (loadConfig() as unknown as Record<string | symbol, unknown>)[prop];
  },
});
