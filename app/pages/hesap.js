import { register, page, go, toast } from '../core/router.js?v=7';
import { sb, S } from '../core/supabase.js?v=7';
import { esc, ms2, roleTr } from '../core/format.js?v=7';
import { queue, FKEY, QUEUE_STALE_MS, queueAgeSummary, formatQueueAge, clearStaleQueue } from '../core/queue.js?v=7';
import { msBridgeStatus, msBridgeSignIn, msBridgeLinkRow, msBridgeUnlinkLocal, msBridgeUnlinkWp } from '../core/ms-bridge.js?v=7';

export async function hesap() {
  const failed = queue.get(FKEY);
  const age = queueAgeSummary();
  const threshLabel = formatQueueAge(QUEUE_STALE_MS);
  let queueBlock = '';
  if (age.total) {
    queueBlock = '<div class="card"><h2>' + esc('Gönderim kuyruğu') + '</h2>'
      + '<p class="small">' + esc(String(age.total) + ' kayıt bekliyor'
        + (age.oldestMs ? ' · en eskisi ' + formatQueueAge(age.oldestMs) : ''))
      + '</p>'
      + (age.stale
        ? '<div class="netbad" role="alert">'
          + esc('Kuyruk yaşı uyarısı: ' + age.stale + ' kayıt ' + threshLabel + ' eşiğini aştı (en eskisi ' + formatQueueAge(age.oldestMs) + '). Bu bir kayıp değil gecikmedir; sürekli tekrar denenen bir hata kuyruğu bekletebilir.')
          + '</div>'
          + '<button type="button" class="btn d s" id="cq">' + esc('Sıkışmış kayıtları temizle') + '</button>'
        : '<p class="small mut">' + esc('Yeni kayıtlar bağlantı gelince sırayla gönderilir.') + '</p>')
      + '</div>';
  }

  let linkBlock = '<div class="card" id="mslink"><h2>' + esc('MergeSport bağlantısı') + '</h2>'
    + '<p class="small mut">' + esc('Hybridlab hesabı ayrıdır. MergeSport üyeliğinizi bağlayarak tek tıkla geçiş yapabilirsiniz.') + '</p>'
    + '<p class="small" id="mslinkst">' + esc('Durum yükleniyor…') + '</p>'
    + '<div class="row" id="mslinkact"></div></div>';

  page('Hesap', '<div class="card"><p>' + esc(S.user.email) + '</p><p class="mut small">' + esc('Rol: ') + esc(roleTr[S.role]) + '</p><div class="row"><a class="btn" href="#/salon">' + esc('Başka salona katıl') + '</a><button class="btn d" id="lo">' + esc('Çıkış yap') + '</button></div></div>'
    + linkBlock
    + queueBlock
    + (failed.length ? '<div class="card"><h2>' + esc('Sunucunun reddettiği kayıtlar (' + failed.length + ')') + '</h2><div class="tw"><table><tbody>' + failed.slice(-30).reverse().map((f) => '<tr><td class="small">' + esc(new Date(f.at).toLocaleString('tr-TR')) + '</td><td>' + esc(f.op === 'seg' ? (f.row.ref_code + ' ' + ms2(f.row.duration_ms, true)) : f.op) + '</td><td class="small mut">' + esc(f.error) + '</td></tr>').join('') + '</tbody></table></div><button class="btn s" id="fc">' + esc('Listeyi temizle') + '</button></div>' : ''));

  const fc = document.getElementById('fc'); if (fc) fc.onclick = () => { queue.set([], FKEY); hesap(); };
  const cq = document.getElementById('cq');
  if (cq) cq.onclick = () => {
    const before = queueAgeSummary();
    if (!before.stale) { hesap(); return; }
    const msg = before.stale + ' sıkışmış kayıt kuyruktan silinecek. Son ' + threshLabel + ' içinde eklenen kayıtlar kalır. Devam?';
    if (!confirm(msg)) return;
    const n = clearStaleQueue();
    toast(n ? (n + ' sıkışmış kayıt temizlendi.') : 'Temizlenecek sıkışmış kayıt yok.');
    hesap();
  };
  document.getElementById('lo').onclick = async () => {
    const n = queue.get().length;
    if (n && !confirm(n + ' kayıt henüz sunucuya gönderilmedi. Çıkış yaparsanız bu telefondan silinecek. Yine de çıkılsın mı?')) return;
    try { Object.keys(localStorage).filter((k) => k.indexOf('rl_') === 0).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
    await sb.auth.signOut(); S.user = null; go('giris');
  };

  // MergeSport bağlantı paneli
  (async () => {
    const stEl = document.getElementById('mslinkst');
    const act = document.getElementById('mslinkact');
    if (!stEl || !act) return;
    const [wp, row] = await Promise.all([msBridgeStatus(), msBridgeLinkRow()]);
    if (row && row.mergesport_user_id) {
      stEl.innerHTML = esc('Bağlı MergeSport üye #' + row.mergesport_user_id)
        + (row.mergesport_email ? esc(' · ' + row.mergesport_email) : '');
      act.innerHTML = '<button type="button" class="btn d s" id="msun">' + esc('Bağlantıyı kaldır') + '</button>';
      document.getElementById('msun').onclick = async () => {
        if (!confirm('MergeSport bağlantısı kaldırılsın mı? Hybridlab oturumunuz açık kalır.')) return;
        try {
          await msBridgeUnlinkLocal();
          if (wp.logged_in && wp.nonce) await msBridgeUnlinkWp(wp.nonce).catch(() => {});
          toast('Bağlantı kaldırıldı.');
          hesap();
        } catch (e) { toast((e && e.message) || 'Kaldırılamadı', true); }
      };
      return;
    }
    if (wp.logged_in) {
      stEl.textContent = 'MergeSport oturumu açık (' + (wp.display_name || wp.email || '') + ') — henüz Hybridlab’e bağlanmamış.';
      act.innerHTML = '<button type="button" class="btn p s" id="msln">' + esc('Şimdi bağla') + '</button>';
      document.getElementById('msln').onclick = async () => {
        try {
          const r = await msBridgeSignIn();
          if (r.signed_in) { toast('MergeSport bağlandı.'); hesap(); }
          else if (r.otp_sent) toast('E-postanıza bağlantı gönderildi: ' + r.email);
        } catch (e) { toast((e && e.message) || 'Bağlanamadı', true); }
      };
    } else {
      stEl.textContent = 'Bağlı değil. MergeSport’ta oturum açıp buradan bağlayabilirsiniz.';
      act.innerHTML = '<a class="btn s" href="' + esc(wp.login_url || '/giris-yap/') + '">' + esc('MergeSport’a giriş') + '</a>';
    }
  })();
}
register('hesap', hesap);
