// Hybrid Training — hibrit yarış (HYROX biçimli) performans uygulaması. FAZ 1 + Simülasyon Günü.
// Bağımlılık: supabase-js 2.45.4 (uygulamaya gömülü, MIT). Tüm yetki veritabanında (RLS) uygulanır.
// Modüller: core/supabase.js, core/router.js, core/queue.js, core/format.js, pages/*.js.
// ?v=8 cache-bust: Hostinger may otherwise keep stale icon.svg / shell JS.
import { sb, S, loadContext } from './core/supabase.js?v=8';
import { router } from './core/router.js?v=8';
import { flush } from './core/queue.js?v=8';
import './pages/giris.js?v=8';
import './pages/onay.js?v=8';
import './pages/salon.js?v=8';
import './pages/hesap.js?v=8';
import './pages/pano.js?v=8';
import './pages/profil.js?v=8';
import './pages/sporcular.js?v=8';
import './pages/sporcu.js?v=8';
import './pages/oturumlar.js?v=8';
import './pages/canli.js?v=8';
import './pages/formatlar.js?v=8';
import './pages/uyeler.js?v=8';

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { S.user = null; } });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js?v=8').catch(() => {});
(async () => { try { await loadContext(); } catch (e) { console.error(e); } router(); flush(); })();
