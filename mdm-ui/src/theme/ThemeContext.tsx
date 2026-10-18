import { createContext, useContext, useState, useMemo, type ReactNode } from 'react';
import { ThemeProvider as MuiThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import { createDarkTheme, createLightTheme } from './theme';
import { useBrand } from '../config/BrandContext';

type Mode = 'dark' | 'light';

interface ThemeCtx {
  mode: Mode;
  toggleMode: () => void;
  isDark: boolean;
}

const ThemeContext = createContext<ThemeCtx>({ mode: 'dark', toggleMode: () => {}, isDark: true });

export const useThemeMode = () => useContext(ThemeContext);

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const brand = useBrand();
  const [mode, setMode] = useState<Mode>(
    () => (localStorage.getItem('mdm-theme') as Mode) || 'dark',
  );

  const toggleMode = () =>
    setMode((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem('mdm-theme', next);
      return next;
    });

  const theme = useMemo(
    () => mode === 'dark'
      ? createDarkTheme(brand.palette, { darkBackground: brand.darkBackground })
      : createLightTheme(brand.palette),
    [mode, brand.palette, brand.darkBackground],
  );

  const ctx = useMemo<ThemeCtx>(() => ({ mode, toggleMode, isDark: mode === 'dark' }), [mode]);

  return (
    <ThemeContext.Provider value={ctx}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </ThemeContext.Provider>
  );
}
