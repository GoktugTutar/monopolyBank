# Tek Vercel uygulaması

Uygulama tek Next.js projesidir. Ayrı Express/Socket.IO sunucusu, Render servisi, `3001` portu veya `NEXT_PUBLIC_SOCKET_URL` gerekmez. Sayfalar oyun işlemlerini aynı origin üzerindeki `/api/game` adresine gönderir. Küçük oyuncu grubu için yaklaşık iki saniyelik eşzamanlama kullanılır.

## Kurulum

1. Güncel kodu GitHub'daki `GoktugTutar/monopolyBank` deposuna gönderin.
2. Vercel'deki mevcut `monopoly-bank` projesinin Storage bölümünden bir **Upstash Redis** deposu oluşturup bu projeye bağlayın. Plan ve sağlayıcı izinlerini onaylamadan önce kontrol edin. Var olan başka uygulamaların depolarını bu oyun için bağlamayın.
3. Entegrasyonun `KV_REST_API_URL` / `KV_REST_API_TOKEN` veya `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` değişkenlerini **Production** ortamına eklediğini doğrulayın. Bunlar yalnızca sunucuda kullanılır.
4. Uygulamayı yeniden deploy edin. Ortam değişkenlerinin değişmesi mevcut çalışan dağıtıma otomatik uygulanmaz.
5. Canlı adreste iki ayrı sekmeden lobi oluşturma, davet bağlantısıyla katılma, başlatma, transfer, yenileme ve ayrılma akışlarını doğrulayın.

Redis yapılandırılmamışsa sayfalar açılır ancak oyun API'si açıklayıcı bir `STORE_NOT_CONFIGURED` yanıtı verir. Vercel üzerinde belleğe sessizce dönülmez; farklı sunucu kopyaları birbirinden habersiz oyunlar oluşturmaz.

## Veri ve eşzamanlılık

- Tek küçük uygulama durumu, Redis anahtarında saklanır. Varsayılan anahtar `monopoly:production:v1`; Preview ve yerel ortamlar farklı anahtar kullanır.
- İki istek aynı sürümü değiştirirse Redis Lua karşılaştırmalı kayıt yalnızca birini kabul eder. Diğer istek güncel veriyi okuyup yeniden hesaplar.
- Son 50 başarılı işlem kimliği her oturum için tutulur. Ağ tekrarlarında para işlemleri iki kez uygulanmaz.
- Redis bağlantısı koptuğunda işlem başarılı gösterilmez. Aynı kimlikle yeniden denenebilir.
- Oyun verisi sunucu kopyasının yeniden başlamasından etkilenmez. Bir gün kullanılmayan oyunlar temizlenir; veriler kalıcı arşiv amacıyla tutulmaz.

`GAME_STORE_KEY` isteğe bağlıdır. Canlı anahtarı geliştirme/test ortamıyla paylaşmayın. Redis REST token'ı Vercel'in gizli sunucu değişkeninde kalmalıdır.

## Yerel test

`npm run dev` tek başına yeterlidir. Yerel Redis testi istenirse `.env.local` içine depoya ait gizli değişkenler ve farklı bir `GAME_STORE_KEY` ekleyin. `GAME_STORE=redis` ayarı yerelde de Redis'i zorunlu kılar.
