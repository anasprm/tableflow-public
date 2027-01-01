import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiFetch, getToken, setToken } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [restaurant, setRestaurant] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setRestaurant(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch('/api/auth/me');
      setUser(data.user);
      setRestaurant(data.restaurant);
    } catch {
      setToken('');
      setUser(null);
      setRestaurant(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const login = async (email, password, otp = '') => {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { email, password, otp },
    });
    setToken(data.token);
    setUser(data.user);
    setRestaurant(data.restaurant);
    return data;
  };

  const loginDemo = async (role = 'owner') => {
    const data = await apiFetch('/api/auth/demo', {
      method: 'POST',
      body: { role },
    });
    setToken(data.token);
    setUser(data.user);
    setRestaurant(data.restaurant);
    return data;
  };

  const register = async (payload) => {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: payload,
    });
    setToken(data.token);
    setUser(data.user);
    setRestaurant(data.restaurant);
    return data;
  };

  const switchRole = async (role, pin) => {
    const data = await apiFetch('/api/auth/switch-role', {
      method: 'POST',
      body: { role, ...(pin ? { pin } : {}) },
    });
    setToken(data.token);
    setUser(data.user);
    setRestaurant(data.restaurant);
    return data;
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setToken('');
    setUser(null);
    setRestaurant(null);
  };

  const updateRestaurant = (next) => setRestaurant(next);

  return (
    <AuthContext.Provider
      value={{
        user,
        restaurant,
        loading,
        login,
        loginDemo,
        register,
        switchRole,
        logout,
        refreshAuth: loadMe,
        updateRestaurant,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
