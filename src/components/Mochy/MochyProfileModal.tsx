import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Settings,
  User,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import {
  resolveYouTubeAvatarUrl,
  youtubeAuthService,
  type YouTubeAuthStatus,
} from '../../services/youtubeAuthService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { StorageService } from '../../services/storageService';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { openAccountConnectModal } from '../UI/AccountOnboardingModal';
import {
  getProfileAvatarInitial,
  PROFILE_UPDATED_EVENT,
  readStoredCustomDisplayName,
  resolveProfileDisplayName,
} from '../../utils/profileAvatar';

const AvatarCircle: React.FC<{
  src?: string;
  alt: string;
  initial?: string;
  sizeClass?: string;
  fallbackIconClass?: string;
}> = React.memo(({ src, alt, initial = '', sizeClass = 'w-[36px] h-[36px]', fallbackIconClass = 'w-[16px] h-[16px]' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <div
      className={`lg-surface ${sizeClass} rounded-full overflow-hidden shrink-0 flex items-center justify-center`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : initial ? (
        <span className="text-[20px] font-bold text-white/90 uppercase">{initial}</span>
      ) : (
        <User className={`${fallbackIconClass} text-white/75`} aria-hidden="true" />
      )}
    </div>
  );
});
AvatarCircle.displayName = 'AvatarCircle';

const MochyProfileDialog: React.FC = React.memo(() => {
  const { glassPreset, glassIntensity } = useMochyStore(
    useShallow((s) => ({
      glassPreset: s.glassPreset,
      glassIntensity: s.glassIntensity,
    }))
  );

  const {
    setProfileModalOpen,
    userProfile,
    setUserProfile,
    activeMusicPlatform,
    isSpotifyConnected,
    spotifyConnectMode,
    spotifyActiveDeviceName,
    favorites,
    playlists,
    queue,
    effectiveTier,
  } = usePlayerStore(
    useShallow((s) => ({
      setProfileModalOpen: s.setProfileModalOpen,
      userProfile: s.userProfile,
      setUserProfile: s.setUserProfile,
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      spotifyConnectMode: s.spotifyConnectMode,
      spotifyActiveDeviceName: s.spotifyActiveDeviceName,
      favorites: s.favorites,
      playlists: s.playlists,
      queue: s.queue,
      effectiveTier: s.effectiveTier,
    }))
  );

  const { spotifyProfileName, spotifyProfileImage, disconnectSpotify } = useSpotifyPlayer();

  const [ytStatus, setYtStatus] = useState<YouTubeAuthStatus>(() =>
    youtubeAuthService.getCachedStatus()
  );
  const [refreshing, setRefreshing] = useState(false);
  const [customDisplayName, setCustomDisplayName] = useState<string>(() => readStoredCustomDisplayName());

  const historyList = useSyncExternalStore(
    (cb) => playbackHistoryService.subscribe(cb),
    () => playbackHistoryService.getAll(),
    () => playbackHistoryService.getAll()
  );

  // Formulario opcional colapsable de cuenta local Auralis (usa resolveBackendBaseUrl)
  const [showLocalAuth, setShowLocalAuth] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [usernameInput, setUsernameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const cached = youtubeAuthService.getCachedStatus();
    const needsEnrich = Boolean(
      cached.connected &&
        (!cached.user?.picture ||
          !cached.user?.name ||
          /^cuenta youtube( music)?$/i.test(cached.user.name.trim()))
    );
    void youtubeAuthService.getStatus(needsEnrich).then(setYtStatus).catch(() => undefined);
    const onProfileUpdated = () => setCustomDisplayName(readStoredCustomDisplayName());
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    window.addEventListener('storage', onProfileUpdated);
    const unsubYt = youtubeAuthService.subscribe(() => setYtStatus(youtubeAuthService.getCachedStatus()));
    return () => {
      window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
      window.removeEventListener('storage', onProfileUpdated);
      unsubYt();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setProfileModalOpen]);

  const handleRefreshSessions = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const next = await youtubeAuthService.getStatus(true);
      setYtStatus(next);
    } finally {
      setRefreshing(false);
    }
  };

  const handleLocalAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthFeedback(null);
    setSubmitting(true);
    try {
      const base = resolveBackendBaseUrl();
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        authMode === 'register'
          ? { username: usernameInput.trim(), email: emailInput.trim(), password: passwordInput }
          : { email: emailInput.trim(), username: emailInput.trim(), password: passwordInput };
      const res = await fetch(`${base}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
        user?: { id: string; username: string; email?: string; role?: string; genres?: string[] };
      };
      if (!res.ok) throw new Error(data.error || 'No se pudo autenticar');
      if (data.token) StorageService.saveUserToken(data.token);
      if (data.user) {
        setUserProfile({
          id: data.user.id,
          username: data.user.username,
          email: data.user.email,
          role: data.user.role || 'user',
          isGuest: false,
          genres: data.user.genres || [],
        });
      }
      setPasswordInput('');
      setShowLocalAuth(false);
      setAuthFeedback({ type: 'ok', text: 'Sesión Auralis iniciada.' });
    } catch (err) {
      setAuthFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error de conexión con el servidor.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleLocalLogout = () => {
    StorageService.removeUserToken();
    setUserProfile({
      id: 'guest',
      username: 'Invitado',
      role: 'guest',
      isGuest: true,
    });
  };

  const isSpotifyActive = activeMusicPlatform === 'spotify' && isSpotifyConnected;
  const ytAvatar = resolveYouTubeAvatarUrl(ytStatus.user?.picture);
  const heroAvatar = isSpotifyActive
    ? spotifyProfileImage || ytAvatar
    : ytAvatar || spotifyProfileImage;
  const ytCleanName =
    ytStatus.user?.name && !/^cuenta youtube( music)?$/i.test(ytStatus.user.name.trim())
      ? ytStatus.user.name.trim()
      : '';
  const profileNameInput = {
    customName: customDisplayName,
    displayName: userProfile && !userProfile.isGuest ? userProfile.username : null,
    accountName: isSpotifyActive
      ? spotifyProfileName || ytCleanName
      : ytCleanName || spotifyProfileName,
    fallbackEmail: userProfile?.email || null,
  };
  const heroName =
    resolveProfileDisplayName(profileNameInput) ||
    (isSpotifyActive ? 'Spotify' : 'Perfil Auralis');
  const heroInitial = getProfileAvatarInitial(profileNameInput);
  const heroSubtitle = isSpotifyActive
    ? spotifyConnectMode === 'sdk'
      ? 'Spotify Connect · Aura Studio nativo'
      : spotifyConnectMode === 'youtube-fallback'
        ? 'Spotify · YT Music Bridge (audio directo)'
        : `Spotify Connect · ${spotifyActiveDeviceName || 'Sincronizado'}`
    : ytStatus.connected
      ? `YouTube Music · ${ytStatus.authMode === 'innertube-cookie' ? 'Sesión directa' : 'Conectado'}`
      : 'Sin cuenta de streaming conectada';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Perfil de usuario"
      data-lg-preset={glassPreset}
      data-lg-intensity={glassIntensity}
      data-lg-tier={effectiveTier}
      className="mochy-lg-root fixed inset-0 z-[95] flex items-center justify-center p-[16px] select-none bg-transparent"
    >
      <button
        type="button"
        aria-label="Cerrar perfil"
        onClick={() => setProfileModalOpen(false)}
        className="lg-scrim absolute inset-0 cursor-default"
      />

      <div className="lg-modal relative z-10 w-full max-w-[660px] max-h-[86vh] rounded-[14px] flex flex-col overflow-hidden text-white">
        {/* Cabecera con banner sutil reactivo + avatar real */}
        <header className="relative px-[22px] pt-[20px] pb-[18px] border-b border-[var(--lg-border)] shrink-0 overflow-hidden">
          {heroAvatar && (
            <img
              src={heroAvatar}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="mochy-profile-cover-backdrop pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-2xl opacity-30 saturate-150"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(135deg, rgba(var(--lg-tint-primary), 0.24) 0%, rgba(var(--lg-tint-secondary), 0.10) 55%, transparent 100%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between gap-[14px]">
            <div className="min-w-0 flex items-center gap-[14px]">
              <AvatarCircle
                src={heroAvatar}
                alt={heroName}
                initial={heroInitial}
                sizeClass="w-[64px] h-[64px] border border-white/15 shadow-[0_12px_28px_rgba(0,0,0,0.45)]"
                fallbackIconClass="w-[26px] h-[26px]"
              />
              <div className="min-w-0">
                <h2 className="text-[19px] font-bold tracking-[-0.02em] text-white truncate leading-tight">
                  {heroName}
                </h2>
                <p className="text-[12.5px] text-white/68 truncate mt-[3px]">{heroSubtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-[6px] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setProfileModalOpen(false);
                  useMochyStore.getState().setSettingsOpen(true);
                }}
                title="Abrir ajustes"
                aria-label="Abrir ajustes"
                className="lg-surface h-[30px] px-[10px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] flex items-center gap-[5px] text-[12px] font-semibold text-white/80 hover:text-white cursor-pointer transition-colors"
              >
                <Settings className="w-[13.5px] h-[13.5px]" />
                <span>Ajustes</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRefreshSessions()}
                disabled={refreshing}
                title="Actualizar foto y estado de perfil"
                aria-label="Actualizar perfil"
                className="lg-surface w-[30px] h-[30px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/75 hover:text-white cursor-pointer disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-[14px] h-[14px] ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                aria-label="Cerrar perfil"
                className="w-[30px] h-[30px] rounded-[8px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
              >
                <X className="w-[16px] h-[16px]" />
              </button>
            </div>
          </div>
        </header>

        {/* Cuerpo scrollable */}
        <div className="flex-1 min-h-0 overflow-y-auto liquid-glass-scrollbar p-[20px] space-y-[16px]">
          {/* 1. Cuentas de música conectadas */}
          <section aria-label="Cuentas conectadas" className="space-y-[8px]">
            <h3 className="text-[12.5px] font-semibold text-white/68 px-[2px]">
              Cuentas de streaming
            </h3>

            <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
              {/* YouTube Music */}
              <div className="px-[14px] py-[12px] flex items-center justify-between gap-[12px]">
                <div className="min-w-0 flex items-center gap-[12px]">
                  <AvatarCircle src={ytAvatar} alt={ytStatus.user?.name || 'YouTube'} />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white truncate">
                      {ytStatus.connected ? ytStatus.user?.name || 'Cuenta YouTube' : 'YouTube Music'}
                    </p>
                    <p className="text-[12px] text-white/60 truncate">
                      {ytStatus.connected ? 'Conectado · Foto y playlists sincronizadas' : 'Sin conectar'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-[6px] shrink-0">
                  {ytStatus.connected ? (
                    <button
                      type="button"
                      onClick={() => void youtubeAuthService.logout()}
                      className="lg-surface h-[30px] px-[11px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white/85 flex items-center gap-[5px] cursor-pointer transition-colors"
                    >
                      <LogOut className="w-[12.5px] h-[12.5px]" />
                      <span>Salir</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileModalOpen(false);
                        openAccountConnectModal();
                      }}
                      className="lg-play-pill h-[30px] px-[13px] rounded-full text-[12px] font-semibold cursor-pointer"
                    >
                      Conectar
                    </button>
                  )}
                </div>
              </div>

              {/* Spotify Connect */}
              <div className="px-[14px] py-[12px] flex items-center justify-between gap-[12px]">
                <div className="min-w-0 flex items-center gap-[12px]">
                  <AvatarCircle
                    src={spotifyProfileImage}
                    alt={spotifyProfileName || 'Spotify'}
                  />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white truncate">
                      {isSpotifyConnected ? spotifyProfileName || 'Spotify' : 'Spotify Connect'}
                    </p>
                    <p className="text-[12px] text-white/60 truncate">
                      {isSpotifyConnected
                        ? spotifyConnectMode === 'sdk'
                          ? 'Conectado · Reproductor Aura Studio'
                          : spotifyConnectMode === 'youtube-fallback'
                            ? 'Spotify · YT Music Bridge (audio directo)'
                            : `Conectado · ${spotifyActiveDeviceName || 'Remoto'}`
                        : 'Sin conectar'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-[6px] shrink-0">
                  {isSpotifyConnected ? (
                    <button
                      type="button"
                      onClick={() => void disconnectSpotify()}
                      className="lg-surface h-[30px] px-[11px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white/85 flex items-center gap-[5px] cursor-pointer transition-colors"
                    >
                      <LogOut className="w-[12.5px] h-[12.5px]" />
                      <span>Salir</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileModalOpen(false);
                        openAccountConnectModal();
                      }}
                      className="lg-play-pill h-[30px] px-[13px] rounded-full text-[12px] font-semibold cursor-pointer"
                    >
                      Conectar
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 2. Resumen compacto de tu biblioteca */}
          <section aria-label="Resumen de biblioteca" className="space-y-[8px]">
            <h3 className="text-[12.5px] font-semibold text-white/68 px-[2px]">Tu biblioteca</h3>
            <div className="lg-surface rounded-[10px] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--lg-border)]">
              {[
                { label: 'Me gusta', value: favorites.length },
                { label: 'Playlists', value: playlists.length },
                { label: 'En cola', value: queue.length },
                { label: 'Historial', value: historyList.length },
              ].map((stat) => (
                <div key={stat.label} className="px-[14px] py-[11px]">
                  <p className="text-[11.5px] text-white/55">{stat.label}</p>
                  <p className="text-[16px] font-bold text-white tabular-nums mt-[2px]">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 3. Cuenta local Auralis (opcional y colapsable) */}
          <section aria-label="Cuenta local Auralis" className="space-y-[8px]">
            <div className="lg-surface rounded-[10px] overflow-hidden">
              <div className="px-[14px] py-[12px] flex items-center justify-between gap-[12px]">
                <div className="min-w-0 flex items-center gap-[10px]">
                  <Link2 className="w-[15px] h-[15px] text-white/68 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-white truncate">
                      {userProfile && !userProfile.isGuest
                        ? `Cuenta Auralis · ${userProfile.username}`
                        : 'Cuenta local Auralis (opcional)'}
                    </p>
                    <p className="text-[11.5px] text-white/58 truncate">
                      {userProfile && !userProfile.isGuest
                        ? userProfile.email || 'Sesión guardada en este equipo'
                        : 'Guarda preferencias y sincronización local en el servidor.'}
                    </p>
                  </div>
                </div>

                {userProfile && !userProfile.isGuest ? (
                  <button
                    type="button"
                    onClick={handleLocalLogout}
                    className="lg-surface h-[28px] px-[10px] rounded-[7px] hover:bg-[var(--lg-surface-hover)] text-[11.5px] font-semibold text-white/85 cursor-pointer shrink-0"
                  >
                    Cerrar sesión
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowLocalAuth((v) => !v)}
                    className="lg-surface h-[28px] px-[10px] rounded-[7px] hover:bg-[var(--lg-surface-hover)] text-[11.5px] font-semibold text-white/85 inline-flex items-center gap-[5px] cursor-pointer shrink-0"
                  >
                    <LogIn className="w-[12px] h-[12px]" />
                    <span>Acceder</span>
                    {showLocalAuth ? (
                      <ChevronUp className="w-[12px] h-[12px]" />
                    ) : (
                      <ChevronDown className="w-[12px] h-[12px]" />
                    )}
                  </button>
                )}
              </div>

              {showLocalAuth && (!userProfile || userProfile.isGuest) && (
                <form
                  onSubmit={(e) => void handleLocalAuthSubmit(e)}
                  className="px-[14px] pb-[14px] pt-[10px] border-t border-[var(--lg-border)] space-y-[10px]"
                >
                  <div className="lg-surface inline-flex p-[2px] rounded-[8px]">
                    <button
                      type="button"
                      onClick={() => setAuthMode('login')}
                      className={`h-[25px] px-[11px] rounded-[6px] text-[11.5px] font-semibold cursor-pointer ${
                        authMode === 'login' ? 'lg-pill-active text-white' : 'text-white/65'
                      }`}
                    >
                      Iniciar sesión
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthMode('register')}
                      className={`h-[25px] px-[11px] rounded-[6px] text-[11.5px] font-semibold cursor-pointer ${
                        authMode === 'register' ? 'lg-pill-active text-white' : 'text-white/65'
                      }`}
                    >
                      Crear cuenta
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-[8px]">
                    {authMode === 'register' && (
                      <input
                        type="text"
                        required
                        value={usernameInput}
                        onChange={(e) => setUsernameInput(e.target.value)}
                        placeholder="Nombre de usuario"
                        className="lg-surface h-[34px] px-[11px] rounded-[8px] text-[12.5px] text-white placeholder:text-white/40 focus:outline-none focus:border-[var(--lg-border-strong)] select-text"
                      />
                    )}
                    <input
                      type="text"
                      required
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder={authMode === 'register' ? 'Correo electrónico' : 'Usuario o correo'}
                      className="lg-surface h-[34px] px-[11px] rounded-[8px] text-[12.5px] text-white placeholder:text-white/40 focus:outline-none focus:border-[var(--lg-border-strong)] select-text"
                    />
                    <input
                      type="password"
                      required
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Contraseña"
                      className="lg-surface h-[34px] px-[11px] rounded-[8px] text-[12.5px] text-white placeholder:text-white/40 focus:outline-none focus:border-[var(--lg-border-strong)] select-text"
                    />
                  </div>

                  {authFeedback && (
                    <p
                      className={`text-[12px] flex items-center gap-[5px] ${
                        authFeedback.type === 'err' ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {authFeedback.type === 'ok' && <CheckCircle2 className="w-[13px] h-[13px]" />}
                      <span>{authFeedback.text}</span>
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="lg-play-pill h-[32px] px-[16px] rounded-full text-[12px] font-semibold inline-flex items-center gap-[6px] cursor-pointer disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-[13px] h-[13px] animate-spin" />}
                    <span>{authMode === 'register' ? 'Registrarme' : 'Entrar'}</span>
                  </button>
                </form>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
});
MochyProfileDialog.displayName = 'MochyProfileDialog';

/**
 * MochyProfileModal — Modal de Perfil moderno en Liquid Glass (reemplaza al viejo UserProfileModal).
 * Sin consumo en reposo: no monta suscripciones mientras `isProfileModalOpen === false`.
 */
export const MochyProfileModal: React.FC = React.memo(() => {
  const isProfileModalOpen = usePlayerStore((s) => s.isProfileModalOpen);
  if (!isProfileModalOpen) return null;
  return <MochyProfileDialog />;
});

MochyProfileModal.displayName = 'MochyProfileModal';
export default MochyProfileModal;
