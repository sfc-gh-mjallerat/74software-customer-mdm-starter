import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AppThemeProvider } from './theme/ThemeContext';
import { UserProvider } from './context/UserContext';
import { BrandProvider } from './config/BrandContext';
import { MotionProvider } from './theme/motion';
import { ToastProvider } from './components/common/Toast';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrandProvider>
      <AppThemeProvider>
        <MotionProvider>
          <ToastProvider>
            <UserProvider>
              <BrowserRouter>
                <App />
              </BrowserRouter>
            </UserProvider>
          </ToastProvider>
        </MotionProvider>
      </AppThemeProvider>
    </BrandProvider>
  </React.StrictMode>,
);
