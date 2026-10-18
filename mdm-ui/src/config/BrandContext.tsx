import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';

export interface BrandPalette {
  primary: string;
  primaryLight: string;
  primaryDark: string;
  secondary: string;
  secondaryLight: string;
  secondaryDark: string;
  accent: string;
}

export interface BrandConfig {
  id: string;
  name: string;
  fullName: string;
  tagline: string;
  industry: string;
  logo: string;
  palette: BrandPalette;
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
    approval_role?: "FINANCE" | "SALES" | "ALL" | null;
  }>;
  defaultUser: string;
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
  imageCdn: {
    pattern: string;
    fallback: string;
  };
  llmContext: string;
}

// Generic defaults used before /api/config loads — overwritten once the API responds
const DEFAULT_CONFIG: BrandConfig = {
  id: '',
  name: 'MDM',
  fullName: 'MDM',
  tagline: 'Master Data Management — overview & quality insights',
  industry: '',
  logo: 'mdm-logo.svg',
  palette: {
    primary: '#1A3A5C',
    primaryLight: '#2E5A8A',
    primaryDark: '#0F2440',
    secondary: '#00A878',
    secondaryLight: '#33BD96',
    secondaryDark: '#008760',
    accent: '#3B82F6',
  },
  darkBackground: {
    default: '#0B1120',
    paper: '#111B2E',
    card: '#17253D',
    sidebarGradient: 'linear-gradient(180deg, #111B2E 0%, #0B1120 100%)',
  },
  lightBackground: {
    sidebarGradient: 'linear-gradient(180deg, #1A3A5C 0%, #0F2440 100%)',
  },
  users: [],
  defaultUser: '',
  hierarchyRoots: {
    productCatalog: 'Product Catalog',
    customerTree: 'Customer Accounts',
  },
  notifications: [],
  imageCdn: { pattern: '', fallback: '/placeholder-product.png' },
  llmContext: '',
};

const BrandContext = createContext<BrandConfig>(DEFAULT_CONFIG);

export function useBrand() { return useContext(BrandContext); }

export function BrandProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<BrandConfig>(DEFAULT_CONFIG);

  useEffect(() => {
    fetch('/api/config')
      .then(r => r.json())
      .then((data: BrandConfig) => {
        setConfig(data);
        document.title = `${data.name} MDM`;
      })
      .catch(() => {});
  }, []);

  return <BrandContext.Provider value={config}>{children}</BrandContext.Provider>;
}
