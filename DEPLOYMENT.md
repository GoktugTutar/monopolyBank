# Canlı dağıtım

Bu uygulamada iki süreç var: Next.js arayüzü ve Socket.IO oyun sunucusu. Bu repoyu yalnızca Next.js projesi olarak Vercel'e dağıtmak, `socket-server.ts` dosyasını çalıştırmaz.

## Mevcut canlı hatanın kanıtı

16 Aralık 2026'da `https://monopoly-bank-ruby.vercel.app` üzerinde servis edilen JavaScript paketinde `http://192.168.1.9:3001` bağlantısı görüldü. Vercel panelinde kaynak `main`, commit `c2f38e3` (`v5`) ve ortam değişkenleri boştu. Yeni düzeltmelerin yerelde bulunması veya eski commit'in yeniden deploy edilmesi canlı kodu güncellemez.

## Dağıtım sırası

1. Bu düzeltmeleri ve `render.yaml` dosyasını `GoktugTutar/monopolyBank` GitHub deposuna gönder.
2. Render'da bu depodan bir Blueprint oluştur. Hazır `render.yaml`, tek bir **Free** Node Web Service tanımlar; önyüz Vercel'de kalır. Ücretli plan seçme. Depo erişimi/hesap bağlantısı Render panelinden tamamlanır.
3. Sunucu hazır olduğunda panelin verdiği gerçek HTTPS adresini kopyala. Servis adından bir adres varsayma. `<sunucu-adresi>/health` isteği `{"status":"ok"}` dönmeli.
4. Vercel → `monopoly-bank` → Settings → Environment Variables bölümünde **Production** için `NEXT_PUBLIC_SOCKET_URL` değerini bu HTTPS adresi yap. Bu değişken derleme sırasında tarayıcı paketine yazılır; ayarladıktan sonra yeni kodu yeniden deploy et.
5. Render'daki `CORS_ORIGINS` değeri `https://monopoly-bank-ruby.vercel.app` olmalı. Ek özel alan adı kullanılacaksa virgülle ekle. Preview dağıtımlarını aynı sunucuya bağlayacaksan onların tam origin'ini ayrıca tanımla.
6. Canlı sitede iki ayrı sekmeden kod üretme, katılma, başlatma, transfer ve sayfa yenileme akışlarını test et. Canlı doğrulama yapılmadan işi tamamlanmış sayma.

## Komutlar

- Sunucu derlemesi: `npm run build:server`
- Derlenmiş sunucuyu başlatma: `npm run start:server`
- Yerel sunucu: `npm run server`
- Sunucu testleri: `npm test`
- Next.js derlemesi: `npm run build`

Sunucu, platformun verdiği `PORT` üzerinde `0.0.0.0` adresinde dinler. `/health` yalnızca sağlık bilgisi döndürür; oturum veya oyun verisi içermez. Vercel derlemesi, eksik/yerel/HTTP oyun sunucusu adresinde açıklayıcı hata vererek durur; çalışmayan bir arayüzün yanlışlıkla yayımlanması önlenir.

## Sınırlar

Bu dağıtım oyun durumunu tek Node sürecinin belleğinde tutar. Sunucu yeniden başlatıldığında oyunlar sıfırlanır; birden fazla backend instance kullanma. Render Free, 15 dakika trafik gelmeyince uyur ve sonraki bağlantıda uyanması yaklaşık bir dakika sürebilir. Kalıcı oyun saklama veya kesintisiz kullanım istenirse ayrıca tasarlanmalıdır.

Kaynaklar: [Render Blueprint](https://render.com/docs/blueprint-spec), [Render Free sınırları](https://render.com/docs/free).
