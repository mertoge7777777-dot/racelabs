// MergeSport WP ↔ Hybridlab Supabase auth köprüsü (ayrı hesaplar, bağlanabilir SSO).
// Aynı origin: /wp-json/mergesport/v1/hybridlab/* + WP logged_in çerezi.
import { MS_BRIDGE_REST, MS_WP_LOGIN_HINT } from '../config.js?v=7';
import { sb, S, q, loadContext, errMsg } from './supabase.js?v=7';
import { go, toast } from './router.js?v=7';

const STATUS_URL = MS_BRIDGE_REST + 'hybridlab/status';
const BRIDGE_URL = MS_BRIDGE_REST + 'hybridlab/bridge';
const LINK_URL = MS_BRIDGE_REST + 'hybridlab/link';
const UNLINK_URL = MS_BRIDGE_REST + 'hybridlab/unlink';

export async function msBridgeStatus() {
  try {
    const r = await fetch(STATUS_URL, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (!r.ok) return { ok: false, logged_in: false };
    return await r.json();
  } catch (e) {
    return { ok: false, logged_in: false, error: String(e && e.message || e) };
  }
}

async function postBridge(url, body, nonce) {
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (nonce) headers['X-WP-Nonce'] = nonce;
  const r = await fetch(url, { method: 'POST', credentials: 'include', headers, body: body ? JSON.stringify(body) : '{}' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (data && (data.message || data.error)) || ('HTTP ' + r.status);
    throw new Error(typeof msg === 'string' ? msg : 'Köprü isteği başarısız');
  }
  return data;
}

async function claimMergesportLink(msUid, email) {
  const id = Number(msUid);
  if (!id) return;
  await q(sb.rpc('claim_mergesport_link', { p_ms_uid: id, p_email: email || null }));
}

async function afterSession(msUid, email, nonce) {
  await loadContext();
  if (!S.user) return;
  try {
    await claimMergesportLink(msUid, email || S.user.email || '');
  } catch (e) { /* RPC yoksa veya RLS: SSO yine çalışır */ }
  if (nonce && S.user.id) {
    try { await postBridge(LINK_URL, { supabase_user_id: S.user.id }, nonce); } catch (e) {}
  }
}

/**
 * MergeSport oturumu → Hybridlab.
 * @returns {{ redirected?: boolean, otp_sent?: boolean, signed_in?: boolean, email?: string, uid?: number }}
 */
export async function msBridgeSignIn() {
  const st = await msBridgeStatus();
  if (!st.logged_in) {
    location.href = st.login_url || MS_WP_LOGIN_HINT;
    return { redirected: true };
  }
  const data = await postBridge(BRIDGE_URL, {}, st.nonce);

  if (data.mode === 'supabase_sso' && data.hashed_token) {
    await q(sb.auth.verifyOtp({ type: 'email', token_hash: data.hashed_token }));
    await afterSession(data.uid, data.email, st.nonce);
    return { signed_in: true, uid: data.uid, email: data.email };
  }
  if (data.mode === 'supabase_sso' && data.action_link) {
    location.href = data.action_link;
    return { redirected: true };
  }
  if (data.email) {
    // service_role yok: mevcut Hybridlab OTP akışı (e-posta önceden dolu)
    await q(sb.auth.signInWithOtp({
      email: data.email,
      options: { emailRedirectTo: location.origin + location.pathname },
    }));
    return { otp_sent: true, email: data.email, uid: data.uid };
  }
  throw new Error('Köprü yanıtı eksik.');
}

export async function msBridgeUnlinkWp(nonce) {
  return postBridge(UNLINK_URL, {}, nonce);
}

export async function msBridgeUnlinkLocal() {
  await q(sb.rpc('unlink_mergesport_link'));
}

export async function msBridgeLinkRow() {
  try {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const rows = await q(sb.from('user_mergesport_links').select('mergesport_user_id, mergesport_email, linked_at').eq('user_id', user.id));
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch (e) {
    return null;
  }
}

/** ?ms_bridge=1 ile WP login sonrası otomatik SSO. */
export async function msBridgeMaybeAuto() {
  const params = new URLSearchParams(location.search);
  if (params.get('ms_bridge') !== '1') return false;
  try {
    const st = await msBridgeStatus();
    if (!st.logged_in) return false;
    const data = await postBridge(BRIDGE_URL, {}, st.nonce);
    if (data.mode === 'supabase_sso' && data.hashed_token) {
      await q(sb.auth.verifyOtp({ type: 'email', token_hash: data.hashed_token }));
      await afterSession(data.uid, data.email, st.nonce);
      history.replaceState({}, '', location.pathname + (location.hash || '#/pano'));
      go('pano');
      return true;
    }
    if (data.mode === 'supabase_sso' && data.action_link) {
      location.href = data.action_link;
      return true;
    }
    if (data.email) {
      await q(sb.auth.signInWithOtp({
        email: data.email,
        options: { emailRedirectTo: location.origin + location.pathname },
      }));
      toast('MergeSport e-postanıza Hybridlab giriş bağlantısı gönderildi.');
      history.replaceState({}, '', location.pathname + '#/giris');
      return true;
    }
  } catch (e) {
    toast(errMsg(e), true);
  }
  return false;
}
