# Monopoly Bank — düzeltme ve test raporu

Tarih: 16 Aralık 2026

## Güncel sonuç

**Canlı durum:** Vercel bağlantısı ayrıca incelendi. Site hâlâ `c2f38e3` (`v5`) commit'ini ve eski yerel IP adresini sunuyor. Oyun backend'i ayrıca yayımlanmamış; Vercel ortam değişkenleri boş. Yerel başarı canlı dağıtım başarısı anlamına gelmiyor. `render.yaml`, backend derleme/başlatma komutları, `/health` ve eksik HTTPS backend adresinde Vercel build'ini durduran kontrol hazırlandı. Yeni servis kurulumu ve canlı yayın henüz yapılmadı. Ayrıntılar: [DEPLOYMENT.md](DEPLOYMENT.md).

İlk testte bulunan bağlantı, oturum, katılım ve işlem doğrulama sorunları düzeltildi. Güncel otomatik testlerin **27/27'si geçti**. `npm run build` üretim derlemesi ve TypeScript kontrolü başarılı.

## Yapılan değişiklikler

1. **Bağlantı:** Sabit `192.168.1.9` adresi kaldırıldı. Tarayıcı, sayfanın açıldığı sunucu adına ve 3001 portuna bağlanıyor. Farklı sunucu/HTTPS için `NEXT_PUBLIC_SOCKET_URL` seçeneği eklendi. Ağ adresi ve origin ayarları README ile `.env.example` içinde anlatıldı.
2. **Kalıcı oyuncu kimliği:** Oyuncular artık geçici `socket.id` ile tanınmıyor. Sunucunun verdiği gizli oturum anahtarı sekmede saklanıyor; yenileme ve yeniden bağlantıda aynı oyuncu, bakiye ve yetki geri yükleniyor. Sekmeler ayrı oyuncu olarak kullanılabiliyor.
3. **Kopma davranışı:** Yeniden bağlanmak için 10 saniye bekleniyor. Süre sonunda kuruculuk ve sıra bağlı bir oyuncuya devrediliyor. Çevrimdışı oyuncuların adları/bakiyeleri geçmişte korunuyor.
4. **Lobi bağlantıları:** Oluşturma/katılma sonrası gerçek lobi URL'sine geçiliyor. Lobi sayfası mevcut durumu istiyor. Davet bağlantısını açan yeni oyuncuya kodu dolu katılım formu gösteriliyor. Geçersiz oda ve bağlantı hataları ekranda açıklanıyor.
5. **Katılım ve başlatma:** Kodların boşlukları ve küçük/büyük harfleri normalize ediliyor. Tekrarlı katılım engellendi. En az iki bağlı oyuncu gerekiyor; başlamış oyuna yeni oyuncu alınmıyor, oyun yeniden başlatılarak bakiyeler sıfırlanamıyor. Lobi kapasitesi sekiz oyuncu.
6. **Yetkiler:** İşlemlerde oturumun oda üyeliği, oyuncu kimliği ve sırası sunucuda doğrulanıyor. Başka oyuncu adına transfer/banka işlemi, dışarıdan sıra değiştirme ve yetkisiz geri alma reddediliyor.
7. **Tutarlar ve ayarlar:** Pozitif tam sayı, bakiye ve üst sınır kontrolleri eklendi. Negatif, sıfır, kesirli ve geçersiz tutarlar reddediliyor. Başlangıç bakiyesi, sıra listesi ve hızlı tutarlar doğrulanıyor. Geri alma negatif bakiye oluşturamıyor. İşlem kimlikleri benzersiz.
8. **Oyuncu çıkarma/ayrılma:** Atılan oyuncu gerçek Socket.IO odasından çıkarılıyor ve erişimi kaldırılıyor. Lobi/oyun ekranlarına ayrılma düğmesi eklendi; oyuncu yeni oyun kurabiliyor. Başlamış oyundan ayrılan oyuncu geçmişte kalıyor fakat o oturumla devam eden oyuna yeniden katılamıyor.
9. **Eşzamanlama:** Bileşenler yalnızca kendi event dinleyicilerini temizliyor. İşlem geçmişi oyun durumundan gösteriliyor; yenileme sonrası ilk geçmiş verisinin kaçırılması önlendi. Bağlantı yokken oyun işlemleri kapatılıyor.
10. **Doğrulama:** Gerçek Socket.IO sunucusuna bağlanan, ayrı portta çalışan ve sonunda kapanan entegrasyon testleri eklendi (`npm test`).

## Otomatik test kapsamı

27 test; dağıtım yapılandırması ve sağlık kontrolüne ek olarak kod üretimi, isim/kod doğrulama, tekrarlı katılım, ayarlar, başlangıç koşulları, geç katılım/restart engeli, transfer ve geçmiş eşzamanlaması, tutar kontrolleri, oda üyeliği/yetkiler, banka işlemleri, sıra döngüsü, geri alma, oyuncu atma, yenileme/yeniden bağlantı, oturum değiştirme, kopma sonrası kurucu/sıra devri, kapasite, origin kontrolü ve ayrılma/yeni oyun akışlarını kapsıyor. Testler birden fazla geçersiz girdi de deniyor.

## Tarayıcı doğrulaması

Üretim sürümü Google Chrome misafir oturumunda ayrı sekmelerle test edildi:

- `Kurucu Yeni` adına `TCNAUV` kodlu lobi, normal bağlantı ayarıyla oluştu.
- Lobi yenilendi; oyuncu ve kurucu yetkisi korundu.
- Davet URL'sini açan ikinci sekmede lobi kodu hazır katılım formu geldi. `Misafir Yeni` katıldı.
- Başlangıç bakiyesi 2.000 TL kaydedildi. Oyun iki oyuncuyla başladı ve iki ekrana geçti.
- Kurucu bankadan 100 TL ekledi. İki ekranda 2.100 / 2.000 TL bakiyeler ve doğru isimli işlem geçmişi görüldü.
- Oyun sayfası yenilendi; bakiye, oyuncular, geçmiş ve kurucu geri alma yetkisi korundu.
- Kurucu yenilemeden sonra işlemi geri aldı; bakiye 2.000 TL'ye döndü. End Turn ile sıra misafire geçti.
- Son sürümde `0B878B` lobisinden ayrılma düğmesiyle ana sayfaya dönüldü; aynı sekmede `TBI3AJ` kodlu yeni lobi oluşturuldu.

## Kapsam sınırları

Oyun ve oturum verileri sunucunun belleğinde tutulmaya devam ediyor; backend yeniden başlatılırsa kaybolur. Fiziksel ikinci cihaz, mobil görünüm ve yük testi bu çalışmada yapılmadı. Yerel ağ origin senaryoları otomatik testlerle kontrol edildi.
