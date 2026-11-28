// Hybridlab yapılandırması. Bu anahtar "publishable/anon" anahtarıdır: tarayıcıda durması güvenlidir,
// yetkiyi veritabanındaki RLS kuralları uygular. SERVİS (service_role) anahtarı ASLA buraya yazılmaz.
export const SUPABASE_URL = 'https://mgywdeoxkssvpkhiircj.supabase.co';
export const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1neXdkZW94a3NzdnBraGlpcmNqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUyMDI0ODMsImV4cCI6MjExMDc3ODQ4M30.5YNUkjVkZ0kKoUsVWqELSW3fMenCioVreknF_dKO0ic';
export const APP_NAME = 'Hybridlab';
export const KVKK_VERSION = 'kvkk-2026-11-taslak';
// MergeSport WP köprüsü (aynı origin). service_role yalnızca Hostinger mu-plugin / wp-config'te.
export const MS_BRIDGE_REST = '/wp-json/mergesport/v1/';
export const MS_WP_LOGIN_HINT = '/giris-yap/?redirect_to=' + encodeURIComponent('/Hybridlab/?ms_bridge=1');
