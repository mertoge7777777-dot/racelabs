import { register, page } from '../core/router.js?v=7';
import { sb, q, S, isStaff } from '../core/supabase.js?v=7';
import { esc, kindTr, statusTr, refLabel } from '../core/format.js?v=7';

export async function pano() {
  const sessions = await q(sb.from('sessions').select('id, title, kind, status, created_at').eq('org_id', S.org.id).order('created_at', { ascending: false }).limit(6));
  let kpi = '';
  if (isStaff()) {
    const { count: na } = await sb.from('athletes').select('id', { count: 'exact', head: true }).eq('org_id', S.org.id);
    const live = sessions.filter((s) => s.status === 'live').length;
    kpi = '<div class="grid g4"><div class="card kpi"><b>' + (na || 0) + '</b><span>Sporcu</span></div><div class="card kpi"><b>' + sessions.length + '</b><span>Son oturum</span></div><div class="card kpi"><b>' + live + '</b><span>Canlı oturum</span></div><div class="card kpi"><b class="mono">' + esc(S.org.join_code || '—') + '</b><span>Salon katılım kodu</span></div></div>';
  }
  const me = !isStaff() ? (await q(sb.from('athletes').select('id').eq('org_id', S.org.id).eq('user_id', S.user.id)))[0] : null;
  let onboard = '';
  if (me) {
    const stats = await q(sb.rpc('athlete_segment_stats', { p_athlete: me.id }));
    const stations = stats.filter((x) => x.ref_code && !/^run_\d+$/.test(x.ref_code) && !/^roxzone_\d+$/.test(x.ref_code));
    const done = Math.min(stations.length, 3);
    if (done < 3) {
      const slots = [];
      for (let i = 0; i < 3; i++) {
        if (stations[i]) slots.push('<li class="ok"><span aria-hidden="true">✓</span> ' + esc(refLabel(stations[i].ref_code)) + '</li>');
        else slots.push('<li><span aria-hidden="true">○</span> ' + (i + 1) + '. istasyon kaydı</li>');
      }
      onboard = '<div class="card"><div class="k">Başlangıç</div><h2>İlk 3 istasyon kaydı</h2>'
        + '<p class="mut small">Tahmin için istasyon süreleri gerekir. ' + done + '/3 tamamlandı.</p>'
        + '<ul class="check">' + slots.join('') + '</ul>'
        + '<a class="btn p" href="#/sporcu/' + me.id + '">Süre ekle</a></div>';
    }
  }
  page('Pano', onboard + kpi
    + '<div class="card gold"><div class="k">Simülasyon günü</div><h2>Yarış provası, canlı sıralama, tahmin</h2><p class="mut small">8 × 1 km koşu + 8 istasyon. Her sporcunun koşu, geçiş ve istasyon süreleri ayrı ayrı kaydedilir; bağlantı koparsa kayıtlar telefonda tutulur.</p>'
    + '<div class="row">' + (isStaff() ? '<a class="btn p" href="#/oturumlar/yeni">Yeni simülasyon</a>' : '') + '<a class="btn" href="#/oturumlar">Oturumlar</a>' + (me ? '<a class="btn" href="#/sporcu/' + me.id + '">Profilim ve tahminim</a>' : '') + '</div></div>'
    + '<div class="card"><h2>Son oturumlar</h2>' + (sessions.length ? '<div class="tw"><table><tbody>' + sessions.map((s) => '<tr><td><a href="#/canli/' + s.id + '">' + esc(s.title) + '</a></td><td>' + esc(kindTr[s.kind]) + '</td><td><span class="tag ' + (s.status === 'live' ? 'g' : s.status === 'finished' ? 'o' : '') + '">' + esc(statusTr[s.status]) + '</span></td><td class="mut small">' + new Date(s.created_at).toLocaleDateString('tr-TR') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="empty">Henüz oturum yok.</div>') + '</div>');
}
register('pano', pano);
