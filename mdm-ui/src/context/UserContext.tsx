import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useBrand } from '../config/BrandContext';

export interface AppUser {
  email: string;
  display_name: string;
  role: string;
  country_scope: string[] | null;
  is_active: boolean;
}

interface UserContextValue {
  currentUser: AppUser | null;
  users: AppUser[];
  switchUser: (email: string) => void;
  isAdmin: boolean;
  isViewer: boolean;
  canEdit: boolean;
}

const UserContext = createContext<UserContextValue>({
  currentUser: null,
  users: [],
  switchUser: () => {},
  isAdmin: false,
  isViewer: false,
  canEdit: false,
});

export function useUser() { return useContext(UserContext); }

const STORAGE_KEY = 'mdm_current_user';

export function UserProvider({ children }: { children: ReactNode }) {
  const brand = useBrand();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [currentEmail, setCurrentEmail] = useState<string>(
    () => localStorage.getItem(STORAGE_KEY) || brand.defaultUser
  );

  // Update default user when config loads (if localStorage is empty). Persist it so API calls
  // (getCurrentUserEmail) send the same identity as the one displayed.
  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY) && brand.defaultUser) {
      localStorage.setItem(STORAGE_KEY, brand.defaultUser);
      setCurrentEmail(brand.defaultUser);
    }
  }, [brand.defaultUser]);

  useEffect(() => {
    fetch('/api/auth/users')
      .then(r => r.json())
      .then(setUsers)
      .catch(() => {});
  }, []);

  const switchUser = useCallback((email: string) => {
    setCurrentEmail(email);
    localStorage.setItem(STORAGE_KEY, email);
    window.location.reload();
  }, []);

  const currentUser = users.find(u => u.email === currentEmail) || null;
  const role = currentUser?.role || 'VIEWER';

  return (
    <UserContext.Provider value={{
      currentUser,
      users,
      switchUser,
      isAdmin: role === 'ADMIN',
      isViewer: role === 'VIEWER',
      canEdit: role === 'ADMIN' || role === 'STEWARD',
    }}>
      {children}
    </UserContext.Provider>
  );
}

export function getCurrentUserEmail(): string {
  return localStorage.getItem(STORAGE_KEY) || 'admin@demo.com';
}
