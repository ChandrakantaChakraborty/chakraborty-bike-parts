import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export function ProtectedRoute({ children, requireOwner = false }) {
  const { session, profile, isOwner, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6">
        <div className="h-10 w-10 rounded-full border-4 border-blue-600 border-t-transparent animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-600">
          Verifying session & role...
        </p>
      </div>
    );
  }

  if (!session || !profile) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requireOwner && !isOwner) {
    return <Navigate to="/pos" replace />;
  }

  return children;
}
