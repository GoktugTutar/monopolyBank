# Monopoly Bank

3–5 kişinin aynı oyunda lobi koduyla buluşup Monopoly bakiyelerini yönetmesi için tek Next.js uygulaması.

## Yerelde çalıştırma

```bash
npm ci
npm run dev
```

[http://localhost:3000](http://localhost:3000) adresini açın. Ayrı sunucu, port veya ikinci komut gerekmiyor. Yerel geliştirmede veri bellekte tutulur; geliştirme süreci kapatıldığında sıfırlanır.

İki ayrı sekmede oyuncu adlarını girin. Birinde Create ile lobi oluşturun, diğerinde kodla Join yapın. Kurucu en az iki bağlı oyuncuyla oyunu başlatabilir. Davet bağlantıları `/lobby/KOD` biçimindedir.

## Vercel

Aynı projeyi Vercel'e bağlayın ve bir Upstash Redis deposunu bu projeye ekleyin. Veritabanının sunucuya ait ortam değişkenleri yeterlidir; ayrı oyun sunucusu veya `NEXT_PUBLIC_SOCKET_URL` kullanılmaz. Kurulum ayrıntıları [DEPLOYMENT.md](DEPLOYMENT.md) içinde.

- Sayfalar ve `/api/game` aynı uygulamada çalışır.
- Bir işlemden sonra kendi ekranınız hemen güncellenir; diğer oyuncular yaklaşık iki saniyede bir eşzamanlanır. Arka plandaki sekmeler beş saniyede bir kontrol edilir; lobide olmayan sekmeler düzenli istek göndermez.
- Redis tüm Vercel kopyalarının aynı lobi ve bakiyeleri kullanmasını sağlar. Eşzamanlı işlemler atomik karşılaştırmalı kayıtla korunur. Aynı işlem ağ sorunu nedeniyle tekrar gönderilirse iki kez uygulanmaz.
- Oturum aynı sekmede yenileme sonrasında korunur. Bağlantı yokluğu yaklaşık 30 saniyede algılanır; 10 saniyelik ek bekleme sonunda sıra/kuruculuk bağlı oyuncuya geçer. İstek gelmediğinde arka planda çalışan bir zamanlayıcı yoktur; kontroller sonraki oyun isteğinde yapılır.
- Bir gün kullanılmayan lobiler ve oturumlar temizlenir. Bütün uygulama anahtarı son kayıt işleminden yedi gün sonra zaman aşımına uğrar.
- Lobide en fazla sekiz oyuncu olabilir. Başladıktan sonra yeni oyuncu alınmaz; ayrılanların adları geçmişte korunur.

Redis token'ını `NEXT_PUBLIC_` değişkenine veya kaynak koda koymayın. `.env.example` yalnızca değişken adlarını içerir.

## Kontroller

```bash
npm test
npm run typecheck
npm run build
npm start
```

Testler lobi akışını, yetkileri, tutar doğrulamasını, yinelenen/eşzamanlı istekleri, oturum geri yüklemeyi, bağlantı kopmasını ve API sınırlarını denetler. Gerçek Redis entegrasyon testi `TEST_REDIS_URL` ve `TEST_REDIS_TOKEN` verildiğinde çalışır; bu değerleri depoya eklemeyin.

Vercel API'sinde `monopoly.requests` ve `monopoly.duration_ms` ölçümleri bulunur; bunlar desteklemeyen ortamlarda işlem yapmaz.
