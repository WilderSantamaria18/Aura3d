/**
 * Utilidad compartida para resolver el nombre visible y la inicial del avatar de perfil.
 * Evita mostrar letras derivadas de placeholders ("Cuenta YouTube", "User", "Invitado", "Perfil")
 * o de prefijos de correo electrónico distintos al nombre visible real.
 */

export const CUSTOM_DISPLAY_NAME_KEY = 'aura3d_liner_display_name';
export const PROFILE_UPDATED_EVENT = 'aura:profile-updated';

const PLACEHOLDER_PROFILE_NAMES = new Set([
  'user',
  'usuario',
  'invitado',
  'guest',
  'perfil',
  'profile',
  'perfil auralis',
  'cuenta',
  'cuenta youtube',
  'cuenta youtube music',
  'cuenta google',
  'youtube',
  'youtube music',
  'spotify',
  'conectado',
  'sin conectar',
  'aura3d',
  'auralis',
]);

function normalizeToken(raw: string): string {
  return raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isPureEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}

export function isValidProfileName(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (isPureEmail(trimmed)) return false;
  const norm = normalizeToken(trimmed);
  if (!norm || PLACEHOLDER_PROFILE_NAMES.has(norm)) return false;
  return true;
}

export interface ProfileNameInput {
  customName?: string | null;
  displayName?: string | null;
  accountName?: string | null;
  fallbackEmail?: string | null;
}

/**
 * Orden estricto:
 * 1. customName (nombre editado en perfil) si es válido
 * 2. displayName (nombre real del perfil autenticado) si es válido
 * 3. accountName (nombre real devuelto por YouTube / Spotify) si es válido
 * Nunca devuelve placeholders ("User", "Invitado", "Cuenta YouTube") ni un correo distinto al nombre visible.
 */
export function resolveProfileDisplayName(input: ProfileNameInput): string {
  if (isValidProfileName(input.customName)) return input.customName!.trim();
  if (isValidProfileName(input.displayName)) return input.displayName!.trim();
  if (isValidProfileName(input.accountName)) return input.accountName!.trim();
  return '';
}

/**
 * Devuelve la primera letra alfanumérica válida del nombre visible real en mayúsculas,
 * o cadena vacía si no hay un nombre real válido (para renderizar un icono de usuario).
 */
export function getProfileAvatarInitial(input: ProfileNameInput): string {
  const name = resolveProfileDisplayName(input);
  if (!name) return '';
  const letterMatch = name.match(/[\p{L}\p{N}]/u);
  return letterMatch ? letterMatch[0].toUpperCase() : name.trim().charAt(0).toUpperCase();
}

export function readStoredCustomDisplayName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(CUSTOM_DISPLAY_NAME_KEY)?.trim() || '';
  } catch {
    return '';
  }
}
