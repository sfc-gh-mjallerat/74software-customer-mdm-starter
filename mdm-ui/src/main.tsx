import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AppThemeProvider } from './theme/ThemeContext';
import { UserProvider } from './context/UserContext';
import { BrandProvider } from './config/BrandContext';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrandProvider>
      <AppThemeProvider>
        <UserProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </UserProvider>
      </AppThemeProvider>
    </BrandProvider>
  </React.StrictMode>,
);
