export interface CreatedAccountHint {
  username: string;
  full_name: string;
  role: string;
}

const CREATED_ACCOUNTS_KEY = "mafar_created_accounts";

/** Read created account hints stored in browser storage for quick sign-in pre-fill. */
export function readCreatedAccounts(): CreatedAccountHint[] {
  try {
    const raw =
      localStorage.getItem(CREATED_ACCOUNTS_KEY) ??
      sessionStorage.getItem(CREATED_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Save a newly created account hint so the sign-in screen can pre-fill its username. */
export function rememberCreatedAccount(entry: CreatedAccountHint): void {
  try {
    const prev = readCreatedAccounts();
    const next = [entry, ...prev.filter((a) => a.username !== entry.username)].slice(0, 8);
    localStorage.setItem(CREATED_ACCOUNTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore restricted browser storage; account is saved server-side.
  }
}
