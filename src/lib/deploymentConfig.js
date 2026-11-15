const loopback = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
export function resolveDeployment({pageOrigin, apiOrigin = ''}) {
  const page = new URL(pageOrigin);
  const local = loopback(page.hostname);
  const target = new URL(apiOrigin || (local ? 'http://127.0.0.1:4180' : page.origin));
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash || target.pathname !== '/') throw new Error('API 設定必須是無帳密、路徑或查詢參數的 HTTP(S) origin。');
  if (!local && (target.protocol !== 'https:' || loopback(target.hostname))) throw new Error('公開網站的 API 必須使用非本機 HTTPS 位址。');
  return {apiOrigin: target.origin, localCredentialsAllowed: local && loopback(target.hostname)};
}
const deployment = resolveDeployment({pageOrigin: globalThis.location?.origin || 'http://127.0.0.1', apiOrigin: import.meta.env?.VITE_ISAFE_API_ORIGIN || ''});
export const API_ORIGIN = deployment.apiOrigin;
// Member session token for paid / formal-project routes (server enforces login, Email verification and ownership).
export function memberAuthHeaders() {
  let token = '';
  try { token = globalThis.localStorage?.getItem('stylematch_token') || ''; } catch { token = ''; }
  return token ? {Authorization: `Bearer ${token}`} : {};
}
export function notifyMemberGate(code) {
  if (code === 'EMAIL_NOT_VERIFIED' || code === 'UNAUTHORIZED') globalThis.dispatchEvent?.(new CustomEvent('stylematch:member-gate', {detail: {code}}));
}
export function localDevelopmentToken() {
  if (!deployment.localCredentialsAllowed) throw new Error('此 API 功能尚未配置正式登入，已阻擋開發身分送往公開服務；請由管理員完成伺服器端身分整合。');
  // Loopback development only: the token comes from a dev-only env var, never a literal in the bundle.
  const devToken = import.meta.env?.DEV ? (import.meta.env?.VITE_ISAFE_LOCAL_DEV_TOKEN || '') : '';
  if (!devToken) throw new Error('本機開發身分未設定（VITE_ISAFE_LOCAL_DEV_TOKEN），已阻擋開發身分。');
  return devToken;
}
