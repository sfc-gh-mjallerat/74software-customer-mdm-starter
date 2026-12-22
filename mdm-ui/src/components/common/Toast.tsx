import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Alert, Button, Snackbar } from '@mui/material';

// One app-wide toast, optionally with an action (e.g. "Undo" after a merge).
type Severity = 'success' | 'info' | 'warning' | 'error';
interface ToastOpts { severity?: Severity; action?: { label: string; onClick: () => void }; duration?: number }
interface ToastState extends ToastOpts { msg: string; key: number }

const ToastContext = createContext<(msg: string, opts?: ToastOpts) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const show = useCallback((msg: string, opts: ToastOpts = {}) => setToast({ msg, key: Date.now(), ...opts }), []);
  const close = () => setToast(null);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <Snackbar
        key={toast?.key}
        open={!!toast}
        autoHideDuration={toast?.duration ?? (toast?.action ? 8000 : 4000)}
        onClose={(_, reason) => { if (reason !== 'clickaway') close(); }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          severity={toast?.severity ?? 'success'}
          variant="filled"
          onClose={close}
          action={toast?.action && (
            <Button color="inherit" size="small" sx={{ fontWeight: 700 }} onClick={() => { toast.action!.onClick(); close(); }}>
              {toast.action.label}
            </Button>
          )}
          sx={{ alignItems: 'center' }}
        >
          {toast?.msg}
        </Alert>
      </Snackbar>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
