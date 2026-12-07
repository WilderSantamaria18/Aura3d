import React, { useState, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { X, Lock, Shield, User, Key, AlertCircle, ArrowRight, Loader2 } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { socketService } from '../../services/socketService';

const AdminDashboard = React.lazy(() =>
  import('./AdminDashboard').then((m) => ({ default: m.default ?? m.AdminDashboard }))
);

export const AdminModal: React.FC = () => {
  const { isAdminModalOpen, setAdminModalOpen } = usePlayerStore(
    useShallow((s) => ({
      isAdminModalOpen: s.isAdminModalOpen,
      setAdminModalOpen: s.setAdminModalOpen,
    }))
  );

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isCheckingToken, setIsCheckingToken] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isAdminModalOpen) return;
    let isMounted = true;
    socketService
      .verifyAdminToken()
      .then((valid) => {
        if (isMounted) setIsAuthenticated(valid);
      })
      .finally(() => {
        if (isMounted) setIsCheckingToken(false);
      });
    return () => {
      isMounted = false;
    };
  }, [isAdminModalOpen]);

  if (!isAdminModalOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErrorMessage('Ingresa usuario y contraseña.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      await socketService.loginAdmin(username.trim(), password);
      setIsAuthenticated(true);
      setPassword('');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = () => {
    socketService.logoutAdmin();
    setIsAuthenticated(false);
    setPassword('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 select-none animate-aura-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAdminModalOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Consola de administración"
    >
      <div className="relative w-full max-w-5xl max-h-[90dvh] overflow-y-auto custom-scrollbar rounded-[28px] p-5 sm:p-6 ios-glass-sheet animate-aura-modal">
        <button
          type="button"
          onClick={() => setAdminModalOpen(false)}
          className="absolute top-4 right-4 w-9 h-9 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer z-10"
          title="Cerrar panel administrativo"
          aria-label="Cerrar panel administrativo"
        >
          <X className="w-4 h-4" />
        </button>

        {isCheckingToken ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-7 h-7 text-white/75 animate-spin" />
            <span className="text-xs text-white/55">Verificando sesión…</span>
          </div>
        ) : isAuthenticated ? (
          <React.Suspense
            fallback={
              <div className="py-24 flex flex-col items-center justify-center gap-3 text-center">
                <Loader2 className="w-7 h-7 text-white/75 animate-spin" />
                <span className="text-xs text-white/55">Cargando consola…</span>
              </div>
            }
          >
            <AdminDashboard onLogout={handleLogout} />
          </React.Suspense>
        ) : (
          <div className="max-w-sm mx-auto py-8 sm:py-12 flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-2xl ios-glass-tile flex items-center justify-center text-white/90 mb-4">
              <Lock className="w-5 h-5" />
            </div>

            <h2 className="font-aesthetic text-xl text-white tracking-tight">
              Acceso Administrativo
            </h2>
            <p className="font-editorial-serif italic text-[14.5px] text-white/60 mt-1 mb-6">
              Autenticación requerida para telemetría y gestión
            </p>

            {errorMessage && (
              <div className="w-full mb-4 p-3 rounded-2xl bg-rose-500/12 border border-rose-400/25 text-rose-200 text-xs flex items-center gap-2 text-left">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="w-full space-y-3.5 text-left text-xs">
              <div>
                <label className="text-[11px] font-semibold text-white/65 mb-1.5 block">
                  Usuario o correo
                </label>
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin@auralis.app"
                    required
                    autoFocus
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/[0.12] text-white placeholder-white/30 focus:outline-none focus:border-white/40 transition-colors text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-white/65 mb-1.5 block">
                  Contraseña
                </label>
                <div className="relative">
                  <Key className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/[0.12] text-white placeholder-white/30 focus:outline-none focus:border-white/40 transition-colors text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full min-h-[42px] rounded-full ios-pill-active ios-press text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verificando…</span>
                  </>
                ) : (
                  <>
                    <span>Entrar al panel</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="pt-2 text-center text-[11px] text-white/45 flex items-center justify-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-white/55" />
                <span>Sesión protegida con JWT</span>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminModal;
