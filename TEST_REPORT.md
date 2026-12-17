# Monopoly Bank — tek uygulama test raporu

Tarih: 17 Aralık 2026

## Güncel durum

Uygulama tek Next.js projesine taşındı. Ayrı oyun sunucusu, Socket.IO, Render yapılandırması ve 3001 portu kaldırıldı. Aynı origin üzerindeki `/api/game` bütün oyun işlemlerini yürütür. Oyun ekranı yaklaşık iki saniyede bir güncellenir.

## Doğrulanan sonuçlar

- **33/33 otomatik test geçti**, gerçek Redis testi dahil.
- Gerçek Redis testinde iki bağımsız istemci aynı lobiyi okudu; eşzamanlı tutar güncellemeleri kaybolmadan işlendi.
- Next.js 16.5.3 / React 19 ile üretim derlemesi ve TypeScript kontrolü geçti.
- Derlenmiş uygulama üzerinden HTTP testi geçti: sayfa, oluşturma, katılma, başlatma, beş eşzamanlı güncelleme, transfer, tekrar deneme, oturum geri yükleme, sıra ve üyelik kontrolleri.
- Test veritabanı geçici, yalnızca test için oluşturulmuş bir Upstash kaynağıydı. Canlı ortam için kullanılmadı; gizli bilgiler repoya yazılmadı.

## Tarayıcı kontrolü

Tek uygulamanın yerel geliştirme sürümünde Chrome misafir oturumuyla iki sekme kullanıldı:

- `Tek Kurucu`, `7FZJ7E` kodlu lobi oluşturdu.
- İkinci sekme davet bağlantısını açtı; `Tek Misafir` katıldı.
- Oyun iki oyuncuyla başladı.
- Kurucu bankadan 100 TL aldı. Misafir ekranında 1.600 / 1.500 TL bakiyeler ve doğru isimli işlem kaydı görüldü.
- Kurucu sayfayı yeniledi; kimlik, kuruculuk, bakiye ve geçmiş korundu.

## Test kapsamı

Kod/isim doğrulama, tekrarlı katılım, başlangıç koşulları, kurucu izinleri, yanlış oda erişimi, negatif/geçersiz tutarlar, bakiye sınırları, transfer ve banka işlemleri, geri alma, sıra döngüsü, bağlantı kopması ve dönüş, oyuncu çıkarma/ayrılma, kapasite, süresi dolan oturumlar, farklı Redis istemcileri, eşzamanlı kayıtlar ve aynı işlemin iki kez uygulanmaması kontrol edildi. Next.js/Vercel proxy arkasında origin doğrulaması ayrıca test edildi.

## Canlı ortam

Vercel CLI `0ffg` hesabında doğrulandı ve mevcut `gs-projects-7988eab3/monopoly-bank` projesine bağlandı. Upstash Free planı seçildi; otomatik ücretli yükseltme kapalı. Sağlayıcı koşullarının hesap sahibi tarafından kabulü istendi. Canlı Redis bağlantısı ve dağıtım henüz tamamlanmadı.

## Sınırlar

Yerel varsayılan veri geliştirme belleğinde tutulur. Vercel'de Redis zorunludur; farklı sunucu kopyaları arasında bellek paylaşımına güvenilmez. Bir gün kullanılmayan oyunlar ve oturumlar temizlenir. Fiziksel ikinci cihaz, mobil görünüm ve yüksek yük testi yapılmadı. Vercel ölçümleri `monopoly.requests` ve `monopoly.duration_ms` adlarını kullanır.
