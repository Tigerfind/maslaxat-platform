import React, { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { AiConsentGate } from './AiConsent/AiConsent';
import { forgetPath, rememberPath } from '../utils/returnPath';

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { isAuthenticated, user, role } = useSelector((state) => state.auth);
  const { key, pathname, search } = useLocation();
  // key «default» — страницу открыли по ссылке; сам вышел из аккаунта — возвращать некуда
  useEffect(() => { if (isAuthenticated) forgetPath(); }, [isAuthenticated]);

  if (!isAuthenticated) {
    if (key === 'default') rememberPath(pathname + search);
    return <Navigate to="/login" replace />;
  }

  // If allowedRoles is specified, check if user has the right role
  if (allowedRoles && allowedRoles.length > 0) {
    const userRole = role || user?.role;
    if (!userRole || !allowedRoles.includes(userRole)) {
      // Redirect to appropriate dashboard based on user's actual role
      if (userRole === 'admin') {
        return <Navigate to="/admin/dashboard" replace />;
      } else if (userRole === 'lawyer') {
        return <Navigate to="/lawyer/dashboard" replace />;
      } else {
        return <Navigate to="/start" replace />;
      }
    }
  }

  // На звонок и у админа вопрос об ИИ не задаём: первый опоздает, второй ИИ не спрашивает
  if ((role || user?.role) === 'admin' || pathname.startsWith('/consultations/video')) return children;
  return <AiConsentGate>{children}</AiConsentGate>;
};

export default ProtectedRoute;
